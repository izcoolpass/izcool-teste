import { randomUUID } from "node:crypto";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { catalogSql } from "@/modules/offers/infrastructure/catalog-queries";
import { benefitInput, type BenefitInput } from "@/modules/offers/domain/benefit";
import { createBenefitSql, reviewBenefitSql, setBenefitStatusSql, updateBenefitSql } from "@/modules/offers/infrastructure/benefit-sql";
import { refusalOf } from "@/modules/offers/infrastructure/pg-errors";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { testUserIds } from "../support/auth-users";
import { asUser, attempt, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createBenefit, createMember, createPartner, createPartnership, createSchool } from "../support/fixtures";

/** D103/D149 — offers: the nine types, approval, moderation, the monthly cap and the catalog (migrations 0029 and offer_types). Every test rolls back. */
let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(() => sql.end({ timeout: 2 }));

const dialect = new PgDialect();
const executorFor = (tx: Tx): SqlExecutor => ({
  async execute<T extends Record<string, unknown>>(query: SQL): Promise<T[]> {
    const compiled = dialect.sqlToQuery(query);
    return (await tx.unsafe(compiled.sql, compiled.params as never[])) as unknown as T[];
  },
});
const as = <T>(tx: Tx, accountId: string, work: (exec: SqlExecutor) => Promise<T>) => asUser(tx, accountId, (sp) => work(executorFor(sp)));

/** A valid form for `offerType`, with the overrides the test needs; parsed like the use case does. */
function offer(extra: Record<string, string> = {}): BenefitInput {
  return benefitInput.parse({
    partnershipId: "", title: "20% no cardápio", description: "", terms: "", offerType: "permanente", discountType: "percent", discountValue: "20", audience: "alunos,funcionarios,dependentes_alunos,dependentes_funcionarios",
    limitRule: "per_day", limitQty: "1", limitScope: "member", cooldownHours: "", weekdays: "0,1,2,3,4,5,6", validFromTime: "", validToTime: "", startsAt: "", endsAt: "", maxRedemptions: "",
    ...extra,
  });
}
const withPartnership = (input: BenefitInput, partnershipId: string) => ({ ...input, partnershipId });

async function world(tx: Tx, mode: "auto" | "manual" = "auto") {
  const [owner, otherOwner, admin, office, student, otherAdmin] = users as [string, string, string, string, string, string];
  for (const u of [owner, otherOwner, admin, office, student, otherAdmin]) await createAccount(tx, u);
  const school = await createSchool(tx);
  const otherSchool = await createSchool(tx);
  await tx`update app.school_settings set promo_approval_mode = ${mode}::app.promo_approval_mode where school_id = ${school}`;
  const partner = await createPartner(tx);
  const otherPartner = await createPartner(tx);
  await assignRole(tx, owner, "partner_owner", { partnerId: partner });
  await assignRole(tx, otherOwner, "partner_owner", { partnerId: otherPartner });
  await assignRole(tx, admin, "school_admin", { schoolId: school });
  await assignRole(tx, office, "school_staff", { schoolId: school });
  await assignRole(tx, otherAdmin, "school_admin", { schoolId: otherSchool });
  await createMember(tx, school, { accountId: student });
  const partnership = await createPartnership(tx, school, partner);
  return { owner, otherOwner, admin, office, student, otherAdmin, school, otherSchool, partner, otherPartner, partnership };
}

const created = async (tx: Tx, w: Awaited<ReturnType<typeof world>>, extra: Record<string, string> = {}) => {
  const result = await as(tx, w.owner, (e) => createBenefitSql(e, w.partner, withPartnership(offer(extra), w.partnership)));
  if (result === "partnership_not_found") throw new Error("unexpected");
  return result;
};
const flashWindow = (fromDays: number, toDays: number) => {
  const at = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 16);
  return { offerType: "relampago", startsAt: at(fromDays), endsAt: at(toDays) };
};

describe("creating an offer (US7.1)", () => {
  it("auto mode publishes at once; manual mode waits for the school; the store and school are fixed by the parceria", () =>
    withRollback(async (tx) => {
      const auto = await world(tx, "auto");
      const a = await created(tx, auto);
      expect(a.approval).toBe("approved");
      const [row] = await tx`select school_id, partner_id, created_by, status::text as status, discount_value::text as discount_value from app.benefits where id = ${a.id}`;
      expect(row).toEqual({ school_id: auto.school, partner_id: auto.partner, created_by: auto.owner, status: "active", discount_value: "20.00" });
      await tx`update app.school_settings set promo_approval_mode = 'manual' where school_id = ${auto.school}`;
      expect((await created(tx, auto, { title: "Outra oferta" })).approval).toBe("pending");
    }));

  it("only an ACTIVE parceria of this store takes an offer; another store's parceria is not found", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const paused = await createPartnership(tx, w.otherSchool, w.partner);
      await tx`update app.partnerships set status = 'paused' where id = ${paused}`;
      expect(await as(tx, w.owner, (e) => createBenefitSql(e, w.partner, withPartnership(offer(), paused)))).toBe("partnership_not_found");
      expect(await as(tx, w.otherOwner, (e) => createBenefitSql(e, w.otherPartner, withPartnership(offer(), w.partnership)))).toBe("partnership_not_found");
      expect((await tx`select count(*)::int as n from app.benefits where partner_id = ${w.partner}`)[0]!.n).toBe(0);
    }));

  it("converts the wall-clock window to instants in the SCHOOL's time zone", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await tx`update app.schools set time_zone = 'America/Sao_Paulo' where id = ${w.school}`;
      const { id } = await created(tx, w, { startsAt: "2030-06-10T09:00", endsAt: "2030-06-20T18:00" });
      const [row] = await tx`select to_char(starts_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as s, to_char(ends_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as e from app.benefits where id = ${id}`;
      expect(row).toEqual({ s: "2030-06-10 12:00", e: "2030-06-20 21:00" }); // UTC-3
    }));
});

describe("offer types (D103)", () => {
  it("D149: all nine types can be created, with the fields of their own type stored", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await tx`update app.school_settings set monthly_promo_cap = 20 where school_id = ${w.school}`;
      const event = { offerType: "evento", startsAt: new Date(Date.now() + 86_400_000).toISOString().slice(0, 16), endsAt: new Date(Date.now() + 8 * 86_400_000).toISOString().slice(0, 16) };
      const forms: Array<[string, Record<string, string>]> = [
        ["evento", event],
        ["estoque_limitado", { offerType: "estoque_limitado", maxRedemptions: "50" }],
        ["reconquista", { offerType: "reconquista", winbackDays: "60" }],
        ["horario_morto", { offerType: "horario_morto", weekdays: "1,2,3", validFromTime: "14:00", validToTime: "17:00", notifyMembers: "on" }],
        ["progressiva", { offerType: "progressiva", discountValue: "10", progressiveEvery: "5", progressiveDiscountValue: "30" }],
      ];
      for (const [type, form] of forms) {
        const { id } = await created(tx, w, { ...form, title: `Oferta ${type}` });
        const [row] = await tx`select offer_type::text as t, max_redemptions as max, winback_days as winback, progressive_every as every,
                                      progressive_discount_value::text as bigger, notify_members as notify from app.benefits where id = ${id}`;
        expect(row).toEqual({
          t: type, max: type === "estoque_limitado" ? 50 : null, winback: type === "reconquista" ? 60 : null, every: type === "progressiva" ? 5 : null,
          bigger: type === "progressiva" ? "30.00" : null, notify: type === "horario_morto",
        });
      }
      // Editing keeps the new fields (and the owner's column grants cover them).
      const { id } = await created(tx, w, { offerType: "reconquista", winbackDays: "90", title: "Reconquista 90" });
      await as(tx, w.owner, (e) => updateBenefitSql(e, w.partner, id, offer({ offerType: "reconquista", winbackDays: "120", title: "Reconquista 90" })));
      expect((await tx`select winback_days as d from app.benefits where id = ${id}`)[0]!.d).toBe(120);
    }));

  it("D149: an event lasts at most 31 days and cannot already be over", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const at = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 16);
      const tooLong = { ...withPartnership(offer({ offerType: "evento", startsAt: at(1), endsAt: at(5) }), w.partnership), endsAtLocal: at(40) };
      expect(refusalOf(await attempt(tx, (sp) => as(sp, w.owner, (e) => createBenefitSql(e, w.partner, tooLong)).catch((e: unknown) => e)))).toEqual({ refused: "event_too_long" });
      const past = withPartnership(offer({ offerType: "evento", startsAt: at(-6), endsAt: at(-1) }), w.partnership);
      expect(refusalOf(await attempt(tx, (sp) => as(sp, w.owner, (e) => createBenefitSql(e, w.partner, past)).catch((e: unknown) => e)))).toEqual({ refused: "event_in_past" });
    }));

  it("D149: the database refuses a half-built offer of the new types, even from a tampered write", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const code = async (input: BenefitInput) => ((await attempt(tx, (sp) => as(sp, w.owner, (e) => createBenefitSql(e, w.partner, withPartnership(input, w.partnership))).catch((e: unknown) => e))) as { code?: string; constraint_name?: string });
      const deadAllWeek = { ...offer({ offerType: "horario_morto", weekdays: "1", validFromTime: "14:00", validToTime: "17:00" }), validWeekdays: [0, 1, 2, 3, 4, 5, 6], validFromTime: null, validToTime: null };
      expect(await code(deadAllWeek)).toMatchObject({ code: "23514", constraint_name: "benefits_dead_hours" });
      const notifyOnPermanent = { ...offer(), notifyMembers: true };
      expect(await code(notifyOnPermanent)).toMatchObject({ code: "23514", constraint_name: "benefits_notify_members" });
      const noWinback = { ...offer({ offerType: "reconquista", winbackDays: "60" }), winbackDays: null };
      expect(await code(noWinback)).toMatchObject({ code: "23514", constraint_name: "benefits_winback" });
      const bigStock = { ...offer({ offerType: "estoque_limitado", maxRedemptions: "50" }), maxRedemptions: 20_000 };
      expect(await code(bigStock)).toMatchObject({ code: "23514", constraint_name: "benefits_limited_stock" });
      const progressive = offer({ offerType: "progressiva", discountValue: "10", progressiveEvery: "5", progressiveDiscountValue: "30" });
      expect(await code({ ...progressive, progressiveDiscountValue: "10.00" })).toMatchObject({ code: "23514", constraint_name: "benefits_progressive" });
      expect(await code({ ...progressive, progressiveEvery: null })).toMatchObject({ code: "23514", constraint_name: "benefits_progressive" });
      expect(await code({ ...progressive, discountType: "gift", discountValue: null })).toMatchObject({ code: "23514" });
      const strayProgressive = { ...offer(), progressiveEvery: 5, progressiveDiscountValue: "30.00" };
      expect(await code(strayProgressive)).toMatchObject({ code: "23514", constraint_name: "benefits_progressive" });
    }));

  it("birthday and first-visit offers carry their fixed limits; the database refuses any other", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      for (const [type, rule] of [["aniversario", "per_year"], ["primeira_visita", "once_ever"]] as const) {
        const { id } = await created(tx, w, { offerType: type, title: `Oferta ${type}`, limitRule: "per_day", limitQty: "5", limitScope: "family" });
        expect((await tx`select limit_rule::text as r, limit_qty as q, limit_scope::text as s from app.benefits where id = ${id}`)[0]).toEqual({ r: rule, q: 1, s: "member" });
      }
      const tampered = { ...withPartnership(offer({ offerType: "aniversario" }), w.partnership), limitRule: "unlimited" as const };
      const refused = await attempt(tx, (sp) => as(sp, w.owner, (e) => createBenefitSql(e, w.partner, tampered)).catch((e: unknown) => e));
      expect(refusalOf(refused)).toEqual({ refused: "offer_limit_fixed" });
    }));

  it("a flash offer lasts at most 14 days and cannot already be over", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await created(tx, w, flashWindow(1, 8));
      const tooLong = { ...withPartnership(offer(flashWindow(1, 5)), w.partnership), endsAtLocal: new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 16) };
      expect(refusalOf(await attempt(tx, (sp) => as(sp, w.owner, (e) => createBenefitSql(e, w.partner, tooLong)).catch((e: unknown) => e)))).toEqual({ refused: "flash_too_long" });
      const past = { ...withPartnership(offer(flashWindow(-3, -1)), w.partnership) };
      expect(refusalOf(await attempt(tx, (sp) => as(sp, w.owner, (e) => createBenefitSql(e, w.partner, past)).catch((e: unknown) => e)))).toEqual({ refused: "flash_in_past" });
    }));

  it("the monthly cap counts every promotion type but never a permanent offer, and names the cap", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await tx`update app.school_settings set monthly_promo_cap = 2 where school_id = ${w.school}`;
      await created(tx, w, { offerType: "aniversario", title: "Aniversário" });
      await created(tx, w, { offerType: "estoque_limitado", maxRedemptions: "10", title: "Estoque" }); // a D149 type counts like any promotion
      await created(tx, w, { title: "Permanente 1" });
      await created(tx, w, { title: "Permanente 2" });
      const refused = await attempt(tx, (sp) => as(sp, w.owner, (e) => createBenefitSql(e, w.partner, withPartnership(offer(flashWindow(1, 3)), w.partnership))).catch((e: unknown) => e));
      expect(refusalOf(refused)).toEqual({ refused: "monthly_cap", cap: 2 });
    }));

  it("the type cannot change after creation", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const { id } = await created(tx, w);
      const refused = await attempt(tx, (sp) => as(sp, w.owner, (e) => updateBenefitSql(e, w.partner, id, offer({ offerType: "primeira_visita" }))).catch((e: unknown) => e));
      expect(refusalOf(refused)).toEqual({ refused: "offer_type_fixed" });
    }));
});

describe("moderation (US7.1)", () => {
  it("the coordination approves or refuses; the office cannot; a refusal needs a reason; the database stamps who and when", () =>
    withRollback(async (tx) => {
      const w = await world(tx, "manual");
      const { id } = await created(tx, w);
      expect(await as(tx, w.admin, (e) => reviewBenefitSql(e, w.school, id, "approved", null))).toBe("ok");
      const [approved] = await tx`select approval_status::text as a, reviewed_by, reviewed_at is not null as stamped from app.benefits where id = ${id}`;
      expect(approved).toEqual({ a: "approved", reviewed_by: w.admin, stamped: true });
      expect(await as(tx, w.admin, (e) => reviewBenefitSql(e, w.school, id, "approved", null))).toBe("unchanged");

      const noReason = await attempt(tx, (sp) => as(sp, w.admin, (e) => reviewBenefitSql(e, w.school, id, "rejected", null)).catch((e: unknown) => e));
      expect((noReason as { hint?: string }).hint).toBe("review_note_required");
      expect(await as(tx, w.office, (e) => reviewBenefitSql(e, w.school, id, "rejected", "Desconto acima do combinado"))).toBe("not_found"); // the office cannot moderate (0012)
      expect(await as(tx, w.admin, (e) => reviewBenefitSql(e, w.school, id, "rejected", "Desconto acima do combinado"))).toBe("ok");
      const [rejected] = await tx`select approval_status::text as a, review_note, reviewed_by from app.benefits where id = ${id}`;
      expect(rejected).toEqual({ a: "rejected", review_note: "Desconto acima do combinado", reviewed_by: w.admin });
      await as(tx, w.admin, (e) => reviewBenefitSql(e, w.school, id, "approved", null));
      expect((await tx`select review_note from app.benefits where id = ${id}`)[0]!.review_note).toBeNull(); // a note belongs to a refusal
    }));

  it("a moderator changes the decision and nothing else; the store never touches approval", () =>
    withRollback(async (tx) => {
      const w = await world(tx, "manual");
      const { id } = await created(tx, w);
      const edit = await attempt(tx, (sp) => asUser(sp, w.admin, (s) => s`update app.benefits set title = 'Trocado pela escola' where id = ${id}`).catch((e: unknown) => e));
      expect((edit as { code?: string }).code).toBe("42501");
      const forged = await attempt(tx, (sp) => asUser(sp, w.admin, (s) => s`update app.benefits set approval_status = 'approved', reviewed_by = ${w.admin} where id = ${id}`).catch((e: unknown) => e));
      expect((forged as { code?: string }).code).toBe("42501");
      const selfApprove = await attempt(tx, (sp) => asUser(sp, w.owner, (s) => s`update app.benefits set approval_status = 'approved' where id = ${id}`).catch((e: unknown) => e));
      expect((selfApprove as { code?: string }).code).toBe("42501");
      expect((await tx`select approval_status::text as a from app.benefits where id = ${id}`)[0]!.a).toBe("pending");
    }));

  it("an offer the school refused goes back to review when the store edits it, in either mode", () =>
    withRollback(async (tx) => {
      const w = await world(tx, "auto");
      const { id } = await created(tx, w);
      await as(tx, w.admin, (e) => reviewBenefitSql(e, w.school, id, "rejected", "Fora do combinado"));
      const same = await as(tx, w.owner, (e) => updateBenefitSql(e, w.partner, id, offer()));
      expect(same).toEqual({ approval: "rejected" }); // nothing changed, nothing to review again
      const edited = await as(tx, w.owner, (e) => updateBenefitSql(e, w.partner, id, offer({ discountValue: "10" })));
      expect(edited).toEqual({ approval: "pending" });
      expect((await tx`select review_note, reviewed_by from app.benefits where id = ${id}`)[0]).toEqual({ review_note: null, reviewed_by: null });
    }));

  it("manual mode: editing an approved offer sends it back; auto mode keeps it published", () =>
    withRollback(async (tx) => {
      const w = await world(tx, "manual");
      const { id } = await created(tx, w);
      await as(tx, w.admin, (e) => reviewBenefitSql(e, w.school, id, "approved", null));
      expect(await as(tx, w.owner, (e) => updateBenefitSql(e, w.partner, id, offer({ title: "Novo título" })))).toEqual({ approval: "pending" });
      await tx`update app.school_settings set promo_approval_mode = 'auto' where school_id = ${w.school}`;
      await as(tx, w.admin, (e) => reviewBenefitSql(e, w.school, id, "approved", null));
      expect(await as(tx, w.owner, (e) => updateBenefitSql(e, w.partner, id, offer({ title: "Título final" })))).toEqual({ approval: "approved" });
    }));

  it("another school's staff and another store's owner find nothing", () =>
    withRollback(async (tx) => {
      const w = await world(tx, "manual");
      const { id } = await created(tx, w);
      expect(await as(tx, w.otherAdmin, (e) => reviewBenefitSql(e, w.otherSchool, id, "approved", null))).toBe("not_found");
      expect(await as(tx, w.otherAdmin, (e) => reviewBenefitSql(e, w.school, id, "approved", null))).toBe("not_found");
      expect(await as(tx, w.otherOwner, (e) => updateBenefitSql(e, w.otherPartner, id, offer({ title: "Roubada" })))).toBe("not_found");
      expect(await as(tx, w.otherOwner, (e) => setBenefitStatusSql(e, w.otherPartner, id, "paused"))).toBe("not_found");
      expect(await as(tx, w.admin, (e) => reviewBenefitSql(e, w.school, randomUUID(), "approved", null))).toBe("not_found");
    }));
});

describe("status and the member's catalog (US7.2)", () => {
  it("pause and resume work; an archived offer stays archived", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const { id } = await created(tx, w);
      expect(await as(tx, w.owner, (e) => setBenefitStatusSql(e, w.partner, id, "paused"))).toBe("ok");
      expect(await as(tx, w.owner, (e) => setBenefitStatusSql(e, w.partner, id, "active"))).toBe("ok");
      expect(await as(tx, w.owner, (e) => setBenefitStatusSql(e, w.partner, id, "archived"))).toBe("ok");
      expect(await as(tx, w.owner, (e) => setBenefitStatusSql(e, w.partner, id, "active"))).toBe("not_found");
      expect((await tx`select status::text as s from app.benefits where id = ${id}`)[0]!.s).toBe("archived");
    }));

  it("a member sees only approved, active offers of an active parceria at the own school", () =>
    withRollback(async (tx) => {
      const w = await world(tx, "manual");
      const visible = await created(tx, w, { title: "Visível" });
      const pending = await created(tx, w, { title: "Aguardando" });
      const paused = await created(tx, w, { title: "Pausada" });
      const rejected = await created(tx, w, { title: "Recusada" });
      await as(tx, w.admin, (e) => reviewBenefitSql(e, w.school, visible.id, "approved", null));
      await as(tx, w.admin, (e) => reviewBenefitSql(e, w.school, paused.id, "approved", null));
      await as(tx, w.admin, (e) => reviewBenefitSql(e, w.school, rejected.id, "rejected", "Não"));
      await as(tx, w.owner, (e) => setBenefitStatusSql(e, w.partner, paused.id, "paused"));
      const seen = async () => (await asUser(tx, w.student, (s) => s`select title from app.benefits order by title`)).map((r) => r.title);
      expect(await seen()).toEqual(["Visível"]);
      expect(pending.approval).toBe("pending");
      // The partnership ends: nothing is left for the member.
      await tx`update app.partnerships set status = 'ended' where id = ${w.partnership}`;
      expect(await seen()).toEqual([]);
    }));
});

describe("one account, cards at two schools (D140)", () => {
  it("lists the offers of every card passed, each with its own audience and school (the cancelled card at school C is not passed: catalogCardsOf leaves it out)", () =>
    withRollback(async (tx) => {
      const account = users[0]!;
      await createAccount(tx, account);
      const partner = await createPartner(tx);
      const [a, b, c] = [await createSchool(tx), await createSchool(tx), await createSchool(tx)] as [string, string, string];
      const partnership = { [a]: await createPartnership(tx, a, partner), [b]: await createPartnership(tx, b, partner), [c]: await createPartnership(tx, c, partner) };
      for (const [school, audience] of [[a, "alunos"], [a, "funcionarios"], [b, "funcionarios"], [b, "alunos"], [c, "todos"]] as const) {
        const id = await createBenefit(tx, partnership[school]!, school, partner);
        await tx`update app.benefits set audience = ${audience}::app.benefit_audience, title = ${audience + "-" + (school === a ? "A" : school === b ? "B" : "C")} where id = ${id}`;
      }
      await createMember(tx, a, { kind: "student", accountId: account });
      await createMember(tx, b, { kind: "employee", accountId: account });
      await createMember(tx, c, { kind: "student", accountId: account, status: "cancelled" });
      const cards = [{ schoolId: a, group: "alunos" as const }, { schoolId: b, group: "funcionarios" as const }];
      const seen = await as(tx, account, (e) => catalogSql(e, cards, { q: "", category: "" }));
      expect(seen.map((o) => o.title).sort()).toEqual(["alunos-A", "funcionarios-B"]);
      expect(new Set(seen.map((o) => o.schoolName)).size).toBe(2);
      // A paused partnership hides its offers, even where another role of the account could read them.
      await tx`update app.partnerships set status = 'paused' where id = ${partnership[b]!}`;
      const afterPause = await as(tx, account, (e) => catalogSql(e, cards, { q: "", category: "" }));
      expect(afterPause.map((o) => o.title)).toEqual(["alunos-A"]);
    }));
});

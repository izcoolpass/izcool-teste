import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { cancelSql, ownerCancelSql, recentSql } from "@/modules/counter/infrastructure/counter-sql";
import { testUserIds } from "../support/auth-users";
import { expectPgError, sql, withRollback } from "../support/db";
import { assignRole, createAccount } from "../support/fixtures";
import { card, confirmUse, counterWorld, executorFor, linkDependent, lookupCards, offer, redemptionIdOf, usesCounted } from "../support/counter";

/** D104 — cancelling a use (US8.5), the one-time courtesy (US8.4) and the SQL helpers behind the limits. Every test rolls back. */
afterAll(() => sql.end({ timeout: 2 }));

describe("cancel (US8.5, D13, D67)", () => {
  it("only the attendant who registered it, within 24 hours; the quota and the courtesy come back", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const m = await card(tx, w.school);
      const b = await offer(tx, w, { limitRule: "unlimited" });
      const id = redemptionIdOf(await confirmUse(tx, w, m.id, b));
      const exec = executorFor(tx);
      expect(await cancelSql(exec, w.device, w.bia, id, "Não era minha")).toBe("not_found");
      expect(await cancelSql(exec, w.device, w.ana, randomUUID(), "Motivo")).toBe("not_found");
      await tx`update app.redemptions set created_at = now() - interval '25 hours' where id = ${id}`;
      expect(await cancelSql(exec, w.device, w.ana, id, "Tarde demais")).toBe("too_late");
      await tx`update app.redemptions set created_at = now() - interval '2 hours' where id = ${id}`;
      expect(await cancelSql(exec, w.device, w.ana, id, "Cliente desistiu")).toBe("ok");
      const [r] = await tx`select status::text as status, cancelled_by, cancel_reason from app.redemptions where id = ${id}`;
      expect(r).toEqual({ status: "cancelled", cancelled_by: w.ana.id, cancel_reason: "Cliente desistiu" });
      expect(await usesCounted(tx, b)).toBe(0);
      expect(await cancelSql(exec, w.device, w.ana, id, "Duas vezes")).toBe("not_found");
      expect((await tx`select count(*)::int as n from app.audit_logs where action = 'redemption.cancel' and entity_id = ${id}`)[0]!.n).toBe(1);
    }));

  it("the list holds only the attendant's own registrations of the last day, each with its school's time zone", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx, { timeZone: "America/Manaus" });
      const m = await card(tx, w.school);
      const b = await offer(tx, w, { limitRule: "unlimited" });
      const mine = redemptionIdOf(await confirmUse(tx, w, m.id, b));
      await tx`update app.redemptions set created_at = created_at - interval '1 minute'`;
      await confirmUse(tx, w, m.id, b, { who: w.bia });
      const old = redemptionIdOf(await confirmUse(tx, w, m.id, b, { who: w.ana }));
      await tx`update app.redemptions set created_at = now() - interval '30 hours' where id = ${old}`;
      const list = await recentSql(executorFor(tx), w.device, w.ana);
      expect(list.map((r) => r.id)).toEqual([mine]);
      expect(list[0]).toMatchObject({ memberCode: m.member_code, benefitTitle: "Almoço 20%", savedCents: 1000, status: "approved", cancellable: true, timeZone: "America/Manaus" });
    }));
});

describe("owner cancel (D147)", () => {
  it("the store owner cancels any attendant's use of THEIR store within 24 hours; the quota comes back", () =>
    withRollback(async (tx) => {
      const users = await testUserIds();
      const w = await counterWorld(tx);
      const other = await counterWorld(tx);
      await createAccount(tx, users[0]!);
      await assignRole(tx, users[0]!, "partner_owner", { partnerId: w.partner });
      await createAccount(tx, users[1]!);
      await assignRole(tx, users[1]!, "partner_owner", { partnerId: other.partner });
      const m = await card(tx, w.school);
      const b = await offer(tx, w, { limitRule: "unlimited" });
      const id = redemptionIdOf(await confirmUse(tx, w, m.id, b));
      const exec = executorFor(tx);
      // Another store's owner, even naming their own store, never reaches this use.
      expect(await ownerCancelSql(exec, users[1]!, other.partner, id, "Não é minha")).toBe("not_found");
      expect(await ownerCancelSql(exec, users[1]!, w.partner, id, "Não sou dono")).toBe("not_found");
      await tx`update app.redemptions set created_at = now() - interval '25 hours' where id = ${id}`;
      expect(await ownerCancelSql(exec, users[0]!, w.partner, id, "Tarde demais")).toBe("too_late");
      await tx`update app.redemptions set created_at = now() - interval '2 hours' where id = ${id}`;
      expect(await ownerCancelSql(exec, users[0]!, w.partner, id, "Registro errado")).toBe("ok");
      const [r] = await tx`select status::text as status, cancelled_by, cancel_reason from app.redemptions where id = ${id}`;
      expect(r).toEqual({ status: "cancelled", cancelled_by: null, cancel_reason: "Registro errado" });
      expect(await usesCounted(tx, b)).toBe(0);
      const [a] = await tx`select after from app.audit_logs where action = 'redemption.cancel' and entity_id = ${id}`;
      expect(a!.after).toMatchObject({ by: "owner", owner_account_id: users[0], staff_id: w.ana.id });
    }));
});

describe("courtesy (US8.4)", () => {
  it("waives one administrative problem once per person, tells the coordination and records who", () =>
    withRollback(async (tx) => {
      const users = await testUserIds();
      const w = await counterWorld(tx);
      await createAccount(tx, users[0]!);
      await assignRole(tx, users[0]!, "school_admin", { schoolId: w.school });
      const m = await card(tx, w.school, { status: "suspended" });
      const b = await offer(tx, w, { limitRule: "unlimited" });
      const [c] = await lookupCards(tx, w, { code: m.member_code });
      expect(c).toMatchObject({ problems: ["aluno_suspenso"], courtesy: "aluno_suspenso" });
      expect(await confirmUse(tx, w, m.id, b)).toMatchObject({ approved: false, reason: "aluno_suspenso" });

      const granted = await confirmUse(tx, w, m.id, b, { courtesy: true });
      expect(granted).toMatchObject({ approved: true, courtesy: true });
      const [r] = await tx`select courtesy, courtesy_reason::text as reason from app.redemptions where id = ${redemptionIdOf(granted)}`;
      expect(r).toEqual({ courtesy: true, reason: "aluno_suspenso" });
      // The grant's partition key was copied inside SQL: it matches the redemption's own created_at to the microsecond.
      const [same] = await tx`select (g.redemption_created_at = r.created_at) as same from app.courtesy_grants g join app.redemptions r on r.id = g.redemption_id where g.member_id = ${m.id}`;
      expect(same).toEqual({ same: true });
      expect((await tx`select kind::text as kind from app.notifications where account_id = ${users[0]!}`).map((n) => n.kind)).toEqual(["courtesy_granted"]);
      expect((await tx`select count(*)::int as n from app.audit_logs where action = 'redemption.courtesy' and school_id = ${w.school}`)[0]!.n).toBe(1);

      // Another attendant (the same one within ten seconds would just be the double tap) meets the used courtesy.
      expect(await confirmUse(tx, w, m.id, b, { courtesy: true, who: w.bia })).toEqual({ rejected: "courtesy_used" });
      expect((await lookupCards(tx, w, { code: m.member_code }))[0]!.courtesy).toBeNull();
    }));

  it("a double tap on the courtesy returns the first record, not 'courtesy used'", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const m = await card(tx, w.school, { status: "suspended" });
      const b = await offer(tx, w, { limitRule: "per_day", limitQty: 1 });
      const first = await confirmUse(tx, w, m.id, b, { courtesy: true });
      const retry = await confirmUse(tx, w, m.id, b, { courtesy: true });
      expect(first).toMatchObject({ approved: true, duplicate: false, courtesy: true });
      expect(retry).toMatchObject({ approved: true, duplicate: true, courtesy: true });
      expect(redemptionIdOf(retry)).toBe(redemptionIdOf(first));
      expect((await tx`select count(*)::int as n from app.redemptions where member_id = ${m.id}`)[0]!.n).toBe(1);
      expect(await tx`select 1 from app.courtesy_grants where member_id = ${m.id}`).toHaveLength(1);
      expect(await usesCounted(tx, b)).toBe(1);
    }));

  it("covers a missing photo once, shared with the other reasons, and records that no photo was checked (D183)", () =>
    withRollback(async (tx) => {
      const users = await testUserIds();
      const w = await counterWorld(tx);
      await createAccount(tx, users[0]!);
      await assignRole(tx, users[0]!, "school_admin", { schoolId: w.school });
      const m = await card(tx, w.school, { photo: "none" });
      const b = await offer(tx, w, { limitRule: "unlimited" });
      expect((await lookupCards(tx, w, { code: m.member_code }))[0]).toMatchObject({ courtesy: "foto_pendente", courtesyUsed: false });
      expect(await confirmUse(tx, w, m.id, b)).toMatchObject({ approved: false, reason: "foto_pendente" });

      const granted = await confirmUse(tx, w, m.id, b, { courtesy: true, photoChecked: false });
      expect(granted).toMatchObject({ approved: true, courtesy: true });
      const [r] = await tx`select courtesy_reason::text as reason, photo_confirmed from app.redemptions where id = ${redemptionIdOf(granted)}`;
      expect(r).toEqual({ reason: "foto_pendente", photo_confirmed: false });
      expect((await tx`select body from app.notifications where account_id = ${users[0]!} and kind = 'courtesy_granted'`)[0]!.body).toContain("sem foto aprovada");

      // One per person, whatever the reason: suspended as well now, the courtesy is gone.
      await tx`update app.members set status = 'suspended' where id = ${m.id}`;
      expect((await lookupCards(tx, w, { code: m.member_code }))[0]).toMatchObject({ courtesy: null, courtesyUsed: true });
      expect(await confirmUse(tx, w, m.id, b, { courtesy: true, photoChecked: false, who: w.bia })).toEqual({ rejected: "courtesy_used" });
    }));

  it("a card that has a photo never goes through without the photo check, and the database refuses to record it (D183)", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const b = await offer(tx, w, { limitRule: "unlimited" });
      const suspended = await card(tx, w.school, { status: "suspended" });
      const fine = await card(tx, w.school);
      for (const m of [suspended, fine]) expect(await confirmUse(tx, w, m.id, b, { courtesy: true, photoChecked: false })).toEqual({ rejected: "photo_unchecked" });
      const id = redemptionIdOf(await confirmUse(tx, w, fine.id, b));
      await expectPgError(tx.savepoint((sp) => sp`update app.redemptions set photo_confirmed = false where id = ${id}`), "23514");
    }));

  it("never covers a cancelled enrollment, with or without a photo; cancelling the use releases it", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const b = await offer(tx, w, { limitRule: "unlimited" });
      const noPhoto = await card(tx, w.school, { photo: "none", status: "cancelled" });
      const cancelled = await card(tx, w.school, { status: "cancelled" });
      expect(await confirmUse(tx, w, noPhoto.id, b, { courtesy: true })).toMatchObject({ approved: false, reason: "foto_pendente" });
      expect(await confirmUse(tx, w, cancelled.id, b, { courtesy: true })).toMatchObject({ approved: false, reason: "matricula_cancelada" });

      const expired = await card(tx, w.school, { validUntil: "2020-01-01" });
      const granted = await confirmUse(tx, w, expired.id, b, { courtesy: true });
      expect(await cancelSql(executorFor(tx), w.device, w.ana, redemptionIdOf(granted), "Cliente desistiu")).toBe("ok");
      expect(await tx`select 1 from app.courtesy_grants where member_id = ${expired.id}`).toHaveLength(0);
      await tx`update app.redemptions set created_at = created_at - interval '1 minute'`;
      expect(await confirmUse(tx, w, expired.id, b, { courtesy: true })).toMatchObject({ approved: true, courtesy: true });
    }));
});

describe("helpers (migrations 0030 and 0031)", () => {
  it("benefit_window gives the school's own calendar, and nothing for rules without one", () =>
    withRollback(async (tx) => {
      const rows = await tx`select r as rule, (select to_char(starts_at at time zone 'America/Sao_Paulo', 'HH24:MI:SS') from app_private.benefit_window(r::app.limit_rule, 'America/Sao_Paulo')) as day_start,
                                   (select ends_at - starts_at from app_private.benefit_window(r::app.limit_rule, 'America/Sao_Paulo'))::text as span
                              from unnest(array['per_day', 'per_week', 'per_semester', 'per_year', 'once_ever', 'cooldown', 'unlimited']) r`;
      const by = Object.fromEntries(rows.map((r) => [r.rule, r]));
      expect(by.per_day).toMatchObject({ day_start: "00:00:00", span: "1 day" });
      expect(by.per_week).toMatchObject({ day_start: "00:00:00", span: "7 days" });
      expect(by.per_year!.day_start).toBe("00:00:00");
      expect(by.once_ever!.day_start).toBeNull();
      expect(by.cooldown!.span).toBeNull();
      expect(by.unlimited!.span).toBeNull();
      const [sem] = await tx`select (extract(epoch from (ends_at - starts_at)) / 86400)::int as semester_months from app_private.benefit_window('per_semester', 'America/Sao_Paulo')`;
      expect([181, 182, 183, 184]).toContain(sem!.semester_months);
    }));

  it("family_member_ids returns the holder and the approved dependents from either side", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const holder = await card(tx, w.school);
      const dep = await card(tx, w.school, { kind: "dependent" });
      const pending = await card(tx, w.school, { kind: "dependent" });
      await linkDependent(tx, w.school, holder.id, dep.id);
      await tx`update app.dependent_slots set slot_index = slot_index where holder_member_id = ${holder.id}`;
      const ids = async (id: string) => (await tx`select app_private.family_member_ids(${id}) as id`).map((r) => r.id as string).sort();
      const expected = [holder.id, dep.id].sort();
      expect(await ids(holder.id)).toEqual(expected);
      expect(await ids(dep.id)).toEqual(expected);
      expect(await ids(pending.id)).toEqual([pending.id]);
    }));

  it("both helpers run as the caller (security invoker) with search_path pinned, and no session may execute them", () =>
    withRollback(async (tx) => {
      const rows = await tx`select p.proname, p.prosecdef, (select c from unnest(p.proconfig) c where c like 'search_path=%') as path,
                                   has_function_privilege('authenticated', p.oid, 'execute') as authd, has_function_privilege('anon', p.oid, 'execute') as anon
                              from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                             where n.nspname = 'app_private' and p.proname in ('family_member_ids', 'benefit_window') order by 1`;
      expect(rows.map((r) => r.proname)).toEqual(["benefit_window", "family_member_ids"]);
      for (const r of rows) expect(r, String(r.proname)).toMatchObject({ prosecdef: false, path: "search_path=\"\"", authd: false, anon: false });
    }));
});

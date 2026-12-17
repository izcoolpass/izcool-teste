import { afterAll, describe, expect, it } from "vitest";
import { attendantByPinSql, attendantSql, counterPhotoPathSql, lookupSql, MISS_LIMIT, STORE_MISS_LIMIT } from "@/modules/counter/infrastructure/counter-sql";
import { counterDigests } from "@/modules/counter/infrastructure/digests";
import { sql, withRollback, type Tx } from "../support/db";
import { hex64 } from "../support/fixtures";
import { card, confirmUse, counterWorld, digestsFor, executorFor, linkDependent, lookupCards, memberCpfDigest, offer, secondSchool, verdictOf, type CounterWorld } from "../support/counter";

/** D104 — the counter engine, reading side: lookup, the card-level verdict, who may see what, and anti-scan. Every test rolls back. */
afterAll(() => sql.end({ timeout: 2 }));

const CPF = "52998224725";
const OTHER_CPF = "11144477735";

const setPartnerStatus = async (tx: Tx, partner: string, status: "paused" | "blocked") => {
  await tx`select set_config('app.partner_status_change', 'allowed', true)`;
  await tx`update app.partners set status = ${status}::app.partner_status where id = ${partner}`;
};

describe("lookup (US8.2, D39)", () => {
  it("finds a card by CPF through the REAL digests: the members' own, never the attempts-log one", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const m = await card(tx, w.school, { cpf: CPF });
      await card(tx, w.school, { cpf: OTHER_CPF });
      const b = await offer(tx, w);
      const [found] = await lookupCards(tx, w, { cpf: CPF });
      expect(found).toMatchObject({ memberId: m.id, kind: "student", problems: [] });
      expect(verdictOf(found!, b)).toEqual({ ok: true });
      expect((await lookupCards(tx, w, { cpf: "39053344705" })).map((c) => c.memberId)).toEqual([]);

      // The two digests of one CPF are different on purpose, and only the members' one matches members.
      const attempts = await tx`select input_digest, found from app.redemption_attempts where partner_id = ${w.partner} order by id`;
      expect(counterDigests.cpf(CPF)).toBe(memberCpfDigest(CPF));
      expect(counterDigests.input({ kind: "cpf", cpf: CPF })).not.toBe(counterDigests.cpf(CPF));
      expect(attempts.map((a) => a.found)).toEqual([true, false]);
      expect(attempts[0]!.input_digest).toBe(counterDigests.input({ kind: "cpf", cpf: CPF }));
      const joined = await tx`select count(*)::int as n from app.redemption_attempts a join app.members m on m.cpf_digest = a.input_digest where a.partner_id = ${w.partner}`;
      expect(joined[0]!.n).toBe(0);
    }));

  it("finds a card by member code, shows its offers and logs the attempt without the input", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const m = await card(tx, w.school, { cpf: CPF });
      const b = await offer(tx, w);
      const [byCode] = await lookupCards(tx, w, { code: m.member_code });
      expect(byCode).toMatchObject({ memberId: m.id, code: m.member_code, kind: "student", problems: [], visitNumber: 1, courtesy: null });
      expect(byCode!.photoId).not.toBeNull();
      expect(verdictOf(byCode!, b)).toEqual({ ok: true });
      const attempts = await tx`select found, method::text as method, input_digest, staff_id from app.redemption_attempts where partner_id = ${w.partner}`;
      expect(attempts).toHaveLength(1);
      expect(attempts.every((a) => a.found && /^[0-9a-f]{64}$/.test(a.input_digest as string) && a.staff_id === w.ana.id)).toBe(true);
      expect(JSON.stringify(attempts)).not.toContain(CPF);
      expect(JSON.stringify(attempts)).not.toContain(m.member_code);
    }));

  it("a person with no parceria at this store is not found, and the miss is logged", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const other = await counterWorld(tx);
      const stranger = await card(tx, other.school);
      expect(await lookupCards(tx, w, { code: stranger.member_code })).toEqual([]);
      expect(await lookupCards(tx, w, { code: "ZZZ-22222" })).toEqual([]);
      expect((await tx`select count(*)::int as n from app.redemption_attempts where partner_id = ${w.partner} and not found`)[0]!.n).toBe(2);
    }));

  it("lists only the offers whose audience fits the card, and not ones that are over", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const student = await card(tx, w.school);
      const staff = await card(tx, w.school, { kind: "employee" });
      const forStudents = await offer(tx, w, { title: "Alunos", audience: "alunos" });
      const forStaff = await offer(tx, w, { title: "Funcionários", audience: "funcionarios" });
      await offer(tx, w, { title: "Encerrada", endsAt: "2020-01-01T00:00:00Z" });
      const [s] = await lookupCards(tx, w, { code: student.member_code });
      const [e] = await lookupCards(tx, w, { code: staff.member_code });
      expect(s!.offers.map((o) => o.benefitId)).toEqual([forStudents]);
      expect(e!.offers.map((o) => o.benefitId)).toEqual([forStaff]);
    }));

  it("one query serves every card found: each keeps ITS school's offers, usage and clock (same CPF at two schools)", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const second = await secondSchool(tx, w, { timeZone: "America/Manaus" });
      const here = await card(tx, w.school, { cpf: CPF });
      const there = await card(tx, second.school, { cpf: CPF });
      const hereOffer = await offer(tx, w, { title: "Aqui", limitRule: "per_day", limitQty: 1 });
      const hereOther = await offer(tx, w, { title: "Aqui também", limitRule: "unlimited" });
      const thereOffer = await offer(tx, { ...second, partner: w.partner }, { title: "Outra escola", limitRule: "unlimited" });
      await confirmUse(tx, w, here.id, hereOffer);

      const cards = await lookupCards(tx, w, { cpf: CPF });
      expect(cards.map((c) => c.memberId).sort()).toEqual([here.id, there.id].sort());
      const a = cards.find((c) => c.memberId === here.id)!;
      const b = cards.find((c) => c.memberId === there.id)!;
      // created_at ties inside one transaction, so the order of two offers is not asserted here.
      expect(a.offers.map((o) => o.benefitId).sort()).toEqual([hereOffer, hereOther].sort());
      expect(b.offers.map((o) => o.benefitId)).toEqual([thereOffer]);
      expect(verdictOf(a, hereOffer)).toMatchObject({ ok: false, reason: "limite_atingido" });
      expect(verdictOf(a, hereOther)).toEqual({ ok: true });
      expect(verdictOf(b, thereOffer)).toEqual({ ok: true });
      expect(a.timeZone).toBe("America/Sao_Paulo");
      expect(b.timeZone).toBe("America/Manaus");
      expect(a.visitNumber).toBe(2);
      expect(b.visitNumber).toBe(1);
    }));
});

describe("card-level verdict (US8.2, D08, D18)", () => {
  const problems = async (tx: Tx, w: CounterWorld, m: { member_code: string }) => (await lookupCards(tx, w, { code: m.member_code }))[0]!.problems;

  it("names every problem in order, and only administrative ones can be waived", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      expect(await problems(tx, w, await card(tx, w.school, { photo: "none" }))).toEqual(["foto_pendente"]);
      expect(await problems(tx, w, await card(tx, w.school, { status: "suspended" }))).toEqual(["aluno_suspenso"]);
      expect(await problems(tx, w, await card(tx, w.school, { status: "cancelled" }))).toEqual(["matricula_cancelada"]);
      expect(await problems(tx, w, await card(tx, w.school, { status: "graduated" }))).toEqual(["vinculo_encerrado"]);
      expect(await problems(tx, w, await card(tx, w.school, { kind: "employee", status: "dismissed" }))).toEqual(["vinculo_encerrado"]);
      expect(await problems(tx, w, await card(tx, w.school, { validUntil: "2020-01-01" }))).toEqual(["carteirinha_vencida"]);
      expect(await problems(tx, w, await card(tx, w.school, { status: "suspended", validUntil: "2020-01-01" }))).toEqual(["aluno_suspenso", "carteirinha_vencida"]);
      expect(await problems(tx, w, await card(tx, w.school, { photo: "none", status: "suspended" }))).toEqual(["foto_pendente", "aluno_suspenso"]);
    }));

  it("a dependent needs an approved link and an active holder; the school must be active", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const holder = await card(tx, w.school);
      const dep = await card(tx, w.school, { kind: "dependent" });
      expect(await problems(tx, w, dep)).toEqual(["dependente_nao_aprovado"]);
      await linkDependent(tx, w.school, holder.id, dep.id);
      expect(await problems(tx, w, dep)).toEqual([]);
      await tx`update app.members set status = 'suspended' where id = ${holder.id}`;
      expect(await problems(tx, w, dep)).toEqual(["aluno_suspenso"]);
      await tx`update app.members set status = 'active' where id = ${holder.id}`;
      await tx`update app.schools set status = 'suspended' where id = ${w.school}`;
      expect(await problems(tx, w, holder)).toEqual(["escola_inativa"]);
    }));
});

describe("only an ACTIVE parceria with an ACTIVE store shows a card (D104)", () => {
  it.each(["pending", "paused", "ended"] as const)("a %s parceria: not found by code or by CPF, no photo path, and the confirmation is a denial", (status) =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const m = await card(tx, w.school, { cpf: CPF });
      const b = await offer(tx, w, { limitRule: "unlimited" });
      const [photo] = await tx<{ id: string; storage_path: string }[]>`select id, storage_path from app.member_photos where member_id = ${m.id}`;
      const exec = executorFor(tx);
      expect(await counterPhotoPathSql(exec, w.partner, photo!.id)).toBe(photo!.storage_path);

      await tx`update app.partnerships set status = ${status}::app.partnership_status where id = ${w.partnership}`;
      expect(await lookupCards(tx, w, { code: m.member_code })).toEqual([]);
      expect(await lookupCards(tx, w, { cpf: CPF })).toEqual([]);
      expect(await counterPhotoPathSql(exec, w.partner, photo!.id)).toBeNull();
      // Between a lookup and the confirmation the parceria changed: a denial, not a crash, and nothing recorded.
      expect(await confirmUse(tx, w, m.id, b)).toMatchObject({ approved: false, reason: "parceria_encerrada" });
      expect((await tx`select count(*)::int as n from app.redemptions where partner_id = ${w.partner}`)[0]!.n).toBe(0);
    }));

  it("a parceria that is active again shows the card again; one with ANOTHER store never does", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const other = await counterWorld(tx);
      const m = await card(tx, w.school);
      await tx`update app.partnerships set status = 'paused' where id = ${w.partnership}`;
      expect(await lookupCards(tx, w, { code: m.member_code })).toEqual([]);
      await tx`update app.partnerships set status = 'active' where id = ${w.partnership}`;
      expect(await lookupCards(tx, w, { code: m.member_code })).toHaveLength(1);
      expect(await lookupCards(tx, other, { code: m.member_code })).toEqual([]);
    }));

  it.each(["paused", "blocked"] as const)("a %s store opens no shift, keeps none, and sees no photo", (status) =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const m = await card(tx, w.school);
      const b = await offer(tx, w, { limitRule: "unlimited" });
      const pin = hex64();
      await tx`update app.partner_staff set pin_digest = ${pin} where id = ${w.ana.id}`;
      const [photo] = await tx<{ id: string }[]>`select id from app.member_photos where member_id = ${m.id}`;
      const exec = executorFor(tx);
      expect(await attendantByPinSql(exec, w.partner, pin)).toMatchObject({ id: w.ana.id });
      expect(await attendantSql(exec, w.partner, w.ana.id)).toMatchObject({ id: w.ana.id });

      await setPartnerStatus(tx, w.partner, status);
      expect(await attendantByPinSql(exec, w.partner, pin)).toBeNull();
      expect(await attendantSql(exec, w.partner, w.ana.id)).toBeNull();
      expect(await counterPhotoPathSql(exec, w.partner, photo!.id)).toBeNull();
      expect(await confirmUse(tx, w, m.id, b)).toEqual({ rejected: "no_shift" });
      expect((await tx`select count(*)::int as n from app.redemptions where partner_id = ${w.partner}`)[0]!.n).toBe(0);
    }));
});

describe("anti-scan (D33, US8.2)", () => {
  it("five misses in 15 minutes block the attendant, not the colleague, and a blocked lookup records nothing", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const exec = executorFor(tx);
      for (let i = 0; i < MISS_LIMIT; i += 1) expect(await lookupCards(tx, w, { code: `ZZZ-2222${i + 3}` })).toEqual([]);
      const target = { kind: "member_code", code: "ZZZ-22227" } as const;
      const blocked = await lookupSql(exec, w.device, w.ana, target, digestsFor(target));
      expect(blocked).toMatchObject({ blocked: { reason: "misses" } });
      expect("blocked" in blocked && blocked.blocked.retryAfterSeconds).toBeGreaterThan(0);
      expect((await tx`select count(*)::int as n from app.redemption_attempts where staff_id = ${w.ana.id}`)[0]!.n).toBe(MISS_LIMIT);
      const m = await card(tx, w.school);
      expect(await lookupCards(tx, w, { code: m.member_code }, w.bia)).toHaveLength(1);
      await tx`update app.redemption_attempts set created_at = now() - interval '16 minutes'`;
      expect(await lookupCards(tx, w, { code: m.member_code })).toHaveLength(1);
    }));

  it("a store cannot multiply its budget with more attendants: 20 misses block everyone at the store", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const m = await card(tx, w.school);
      await tx`insert into app.redemption_attempts (partner_id, staff_id, input_digest, method, found, created_at)
               select ${w.partner}, (array[${w.ana.id}, ${w.bia.id}]::uuid[])[1 + (g % 2)], ${hex64()}, 'member_code', false, now() - interval '2 minutes' from generate_series(1, ${STORE_MISS_LIMIT}) g`;
      const exec = executorFor(tx);
      const target = { kind: "member_code", code: m.member_code } as const;
      for (const who of [w.ana, w.bia]) {
        expect(await lookupSql(exec, w.device, who, target, digestsFor(target))).toMatchObject({ blocked: { reason: "misses" } });
      }
      const other = await counterWorld(tx);
      const m2 = await card(tx, other.school);
      expect(await lookupCards(tx, other, { code: m2.member_code })).toHaveLength(1);
    }));

  it("120 lookups in an hour block even when every one was found", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const m = await card(tx, w.school);
      await tx`insert into app.redemption_attempts (partner_id, staff_id, input_digest, method, found, created_at)
               select ${w.partner}, ${w.ana.id}, ${hex64()}, 'member_code', true, now() - interval '30 minutes' from generate_series(1, 120)`;
      const target = { kind: "member_code", code: m.member_code } as const;
      const out = await lookupSql(executorFor(tx), w.device, w.ana, target, digestsFor(target));
      expect(out).toMatchObject({ blocked: { reason: "hourly" } });
    }));
});

describe("PIN and photo access", () => {
  it("a PIN opens a shift only for an active attendant of the same store", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const other = await counterWorld(tx);
      const pin = hex64();
      const [row] = await tx<{ id: string }[]>`insert into app.partner_staff (partner_id, display_name, pin_digest) values (${w.partner}, 'Caixa', ${pin}) returning id`;
      const exec = executorFor(tx);
      expect(await attendantByPinSql(exec, w.partner, pin)).toMatchObject({ id: row!.id, name: "Caixa" });
      expect(await attendantByPinSql(exec, other.partner, pin)).toBeNull();
      expect(await attendantByPinSql(exec, w.partner, hex64())).toBeNull();
      await tx`update app.partner_staff set status = 'suspended' where id = ${row!.id}`;
      expect(await attendantByPinSql(exec, w.partner, pin)).toBeNull();
    }));

  it("the photo of a card is reachable only by a store partnered with its school, and only while current and approved", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const other = await counterWorld(tx);
      const m = await card(tx, w.school);
      const [photo] = await tx<{ id: string; storage_path: string }[]>`select id, storage_path from app.member_photos where member_id = ${m.id}`;
      const exec = executorFor(tx);
      expect(await counterPhotoPathSql(exec, w.partner, photo!.id)).toBe(photo!.storage_path);
      expect(await counterPhotoPathSql(exec, other.partner, photo!.id)).toBeNull();
      await tx`update app.member_photos set is_current = false where id = ${photo!.id}`;
      expect(await counterPhotoPathSql(exec, w.partner, photo!.id)).toBeNull();
    }));
});

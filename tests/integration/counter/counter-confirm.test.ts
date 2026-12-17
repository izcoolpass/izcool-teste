import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { attendantSql, cancelSql } from "@/modules/counter/infrastructure/counter-sql";
import { sql, withRollback } from "../support/db";
import { card, confirmUse, counterWorld, executorFor, linkDependent, offer, redemptionIdOf, usesCounted } from "../support/counter";

/** D104 — the counter engine, writing side: confirm, savings, the double-tap guard and the limits. Every test rolls back. */
afterAll(() => sql.end({ timeout: 2 }));

describe("confirm (US8.3, D15, D104)", () => {
  it("records the use with the estimated saving (average ticket) and counts it", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx, { avgTicket: 50 });
      const m = await card(tx, w.school);
      const b = await offer(tx, w, { discountValue: 20 });
      const result = await confirmUse(tx, w, m.id, b);
      expect(result).toMatchObject({ approved: true, duplicate: false, courtesy: false, saving: { savedCents: 1000, baseCents: 5000, mode: "estimated" } });
      const [r] = await tx`select member_code, member_kind::text as kind, staff_id, partner_id, method::text as method, status::text as status, purchase_amount, saved_amount::text as saved, discount_amount::text as discount, value_mode::text as mode, photo_confirmed from app.redemptions where benefit_id = ${b}`;
      expect(r).toEqual({ member_code: m.member_code, kind: "student", staff_id: w.ana.id, partner_id: w.partner, method: "member_code", status: "approved", purchase_amount: null, saved: "10.00", discount: "10.00", mode: "estimated", photo_confirmed: true });
      expect(await usesCounted(tx, b)).toBe(1);
    }));

  it("a typed purchase is the base; fixed discounts never exceed it; a gift or combo is counted, not valued", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const m = await card(tx, w.school);
      const percent = await offer(tx, w, { title: "Percent", limitRule: "unlimited" });
      const fixed = await offer(tx, w, { title: "Fixed", discountType: "fixed", discountValue: 15, limitRule: "unlimited" });
      const gift = await offer(tx, w, { title: "Gift", discountType: "gift", limitRule: "unlimited" });
      expect(await confirmUse(tx, w, m.id, percent, { purchaseCents: 8000 })).toMatchObject({ saving: { savedCents: 1600, mode: "real" } });
      await tx`delete from app.redemptions where benefit_id = ${percent}`; // the same-use guard is tested apart
      expect(await confirmUse(tx, w, m.id, fixed, { purchaseCents: 1000 })).toMatchObject({ saving: { savedCents: 1000, baseCents: 1000 } });
      expect(await confirmUse(tx, w, m.id, gift, { purchaseCents: 8000 })).toMatchObject({ saving: { savedCents: 0 } });
    }));

  it("real mode demands a purchase above zero; any mode caps it at ten times the average ticket (at least R$ 5.000)", () =>
    withRollback(async (tx) => {
      const real = await counterWorld(tx, { mode: "real", avgTicket: 50 });
      const m = await card(tx, real.school);
      const b = await offer(tx, real, { limitRule: "unlimited" });
      expect(await confirmUse(tx, real, m.id, b)).toEqual({ rejected: "purchase_required" });
      // A typed zero is not a purchase: it must not slip through and be silently estimated.
      expect(await confirmUse(tx, real, m.id, b, { purchaseCents: 0 })).toEqual({ rejected: "purchase_required" });
      expect(await confirmUse(tx, real, m.id, b, { purchaseCents: 500_001 })).toEqual({ rejected: "purchase_too_high" });
      expect((await tx`select count(*)::int as n from app.redemptions where partner_id = ${real.partner}`)[0]!.n).toBe(0);
      expect(await confirmUse(tx, real, m.id, b, { purchaseCents: 500_000 })).toMatchObject({ approved: true, saving: { savedCents: 100_000 } });
      expect(await usesCounted(tx, b)).toBe(1);

      // Estimated mode keeps accepting no value, and a zero there just falls back to the estimate.
      const estimated = await counterWorld(tx, { avgTicket: 50 });
      const e = await card(tx, estimated.school);
      const eb = await offer(tx, estimated, { limitRule: "unlimited" });
      expect(await confirmUse(tx, estimated, e.id, eb, { purchaseCents: 0 })).toMatchObject({ approved: true, saving: { savedCents: 1000, mode: "estimated" } });

      const noTicket = await counterWorld(tx, { avgTicket: null });
      const m2 = await card(tx, noTicket.school);
      const b2 = await offer(tx, noTicket, { limitRule: "unlimited" });
      expect(await confirmUse(tx, noTicket, m2.id, b2)).toMatchObject({ approved: true, saving: { savedCents: 0, baseCents: null, mode: "estimated" } });
    }));

  it("a double tap within ten seconds is the same use, not a second one", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const m = await card(tx, w.school);
      const b = await offer(tx, w, { limitRule: "unlimited" });
      const first = await confirmUse(tx, w, m.id, b);
      const second = await confirmUse(tx, w, m.id, b);
      expect(first).toMatchObject({ approved: true, duplicate: false });
      expect(second).toMatchObject({ approved: true, duplicate: true });
      expect(redemptionIdOf(first)).toBe(redemptionIdOf(second));
      expect(await usesCounted(tx, b)).toBe(1);
    }));

  it("the double tap on a LIMITED offer returns the first record, not 'limite atingido'", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx, { avgTicket: 50 });
      const m = await card(tx, w.school);
      const b = await offer(tx, w, { limitRule: "per_day", limitQty: 1 });
      const first = await confirmUse(tx, w, m.id, b);
      const retry = await confirmUse(tx, w, m.id, b);
      expect(first).toMatchObject({ approved: true, duplicate: false, saving: { savedCents: 1000 } });
      expect(retry).toMatchObject({ approved: true, duplicate: true, saving: { savedCents: 1000, mode: "estimated" } });
      expect(redemptionIdOf(retry)).toBe(redemptionIdOf(first));
      expect(await usesCounted(tx, b)).toBe(1);
      expect((await tx`select count(*)::int as n from app.redemptions where benefit_id = ${b}`)[0]!.n).toBe(1);
      // Another attendant, or the same one after ten seconds, is a real second use and meets the limit.
      expect(await confirmUse(tx, w, m.id, b, { who: w.bia })).toMatchObject({ approved: false, reason: "limite_atingido" });
      await tx`update app.redemptions set created_at = created_at - interval '11 seconds' where benefit_id = ${b}`;
      expect(await confirmUse(tx, w, m.id, b)).toMatchObject({ approved: false, reason: "limite_atingido" });
    }));

  it("the double tap on a stock offer and on a typed purchase keeps the first record too", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx, { mode: "real" });
      const m = await card(tx, w.school);
      const pool = await offer(tx, w, { limitRule: "total_pool", maxRedemptions: 1 });
      const first = await confirmUse(tx, w, m.id, pool, { purchaseCents: 8000 });
      const retry = await confirmUse(tx, w, m.id, pool, { purchaseCents: 8000 });
      expect(first).toMatchObject({ approved: true, duplicate: false, saving: { savedCents: 1600, baseCents: 8000, mode: "real" } });
      expect(retry).toMatchObject({ approved: true, duplicate: true, saving: { savedCents: 1600, baseCents: 8000, mode: "real" } });
      expect(await usesCounted(tx, pool)).toBe(1);
    }));

  it("a verdict that flipped since the lookup comes back as a denial and records nothing", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const m = await card(tx, w.school);
      const b = await offer(tx, w);
      await tx`update app.members set status = 'suspended' where id = ${m.id}`;
      expect(await confirmUse(tx, w, m.id, b)).toMatchObject({ approved: false, reason: "aluno_suspenso" });
      expect((await tx`select count(*)::int as n from app.redemptions where partner_id = ${w.partner}`)[0]!.n).toBe(0);
      expect(await usesCounted(tx, b)).toBe(0);
    }));

  it("another store's offer and another school's card are refused; a suspended attendant is sent back to the PIN pad", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const other = await counterWorld(tx);
      const mine = await card(tx, w.school);
      const theirs = await card(tx, other.school);
      const b = await offer(tx, w);
      const otherOffer = await offer(tx, other);
      expect(await confirmUse(tx, w, theirs.id, b)).toEqual({ rejected: "benefit_not_found" });
      expect(await confirmUse(tx, w, mine.id, otherOffer)).toEqual({ rejected: "benefit_not_found" });
      await tx`update app.partner_staff set status = 'suspended' where id = ${w.ana.id}`;
      // Not "this offer is gone": the attendant is, so the use case clears the shift and the PIN pad returns.
      expect(await confirmUse(tx, w, mine.id, b)).toEqual({ rejected: "no_shift" });
      expect(await attendantSql(executorFor(tx), w.partner, w.ana.id)).toBeNull();
      expect((await tx`select count(*)::int as n from app.redemptions where partner_id = ${w.partner}`)[0]!.n).toBe(0);
    }));
});

describe("limits (US7.1, §5.4)", () => {
  it("per day: the second use is refused until the school's midnight", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const m = await card(tx, w.school);
      const b = await offer(tx, w, { limitRule: "per_day", limitQty: 1 });
      await confirmUse(tx, w, m.id, b);
      await tx`update app.redemptions set created_at = created_at - interval '11 seconds' where benefit_id = ${b}`;
      const second = await confirmUse(tx, w, m.id, b);
      expect(second).toMatchObject({ approved: false, reason: "limite_atingido" });
      const [nextRow] = await tx`select to_json(date_trunc('day', now() at time zone 'America/Sao_Paulo') + interval '1 day') #>> '{}' as next`;
      const next = nextRow!.next;
      const local = new Date((second as { nextAt: string }).nextAt).toLocaleString("sv-SE", { timeZone: "America/Sao_Paulo" }).replace(" ", "T");
      expect(local.slice(0, 16)).toBe((next as string).slice(0, 16));
    }));

  it("a quantity above one allows that many; once-ever and cooldown follow their own clocks", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const m = await card(tx, w.school);
      const twice = await offer(tx, w, { title: "Duas", limitRule: "per_month", limitQty: 2 });
      const ago = async (id: string, seconds: number) => tx`update app.redemptions set created_at = created_at - make_interval(secs => ${seconds}) where benefit_id = ${id}`;
      await confirmUse(tx, w, m.id, twice);
      await ago(twice, 60);
      expect(await confirmUse(tx, w, m.id, twice)).toMatchObject({ approved: true, duplicate: false });
      await ago(twice, 60);
      expect(await confirmUse(tx, w, m.id, twice)).toMatchObject({ approved: false, reason: "limite_atingido" });

      const once = await offer(tx, w, { title: "Única", limitRule: "once_ever" });
      await confirmUse(tx, w, m.id, once);
      await ago(once, 3600 * 24 * 400);
      expect(await confirmUse(tx, w, m.id, once)).toMatchObject({ approved: false, reason: "limite_atingido", nextAt: null });

      const cool = await offer(tx, w, { title: "Intervalo", limitRule: "cooldown", cooldownHours: 24 });
      await confirmUse(tx, w, m.id, cool);
      await ago(cool, 3600 * 23);
      const blocked = await confirmUse(tx, w, m.id, cool);
      expect(blocked).toMatchObject({ approved: false, reason: "limite_atingido" });
      const hoursLeft = ((new Date((blocked as { nextAt: string }).nextAt).getTime() - Date.now()) / 3_600_000);
      expect(hoursLeft).toBeGreaterThan(0.9);
      expect(hoursLeft).toBeLessThan(1.1);
      await ago(cool, 3600 * 2);
      expect(await confirmUse(tx, w, m.id, cool)).toMatchObject({ approved: true });
    }));

  it("a family offer counts the holder and every approved dependent together", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const holder = await card(tx, w.school);
      const dep = await card(tx, w.school, { kind: "dependent" });
      await linkDependent(tx, w.school, holder.id, dep.id);
      const family = await offer(tx, w, { title: "Família", limitRule: "per_day", limitQty: 1, limitScope: "family" });
      const personal = await offer(tx, w, { title: "Pessoal", limitRule: "per_day", limitQty: 1, limitScope: "member" });
      await confirmUse(tx, w, holder.id, family);
      await confirmUse(tx, w, holder.id, personal);
      await tx`update app.redemptions set created_at = created_at - interval '1 minute'`;
      expect(await confirmUse(tx, w, dep.id, family)).toMatchObject({ approved: false, reason: "limite_atingido" });
      expect(await confirmUse(tx, w, dep.id, personal)).toMatchObject({ approved: true });
    }));

  it("a stock is spent exactly once per use and a cancellation gives it back", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const [a, b2] = [await card(tx, w.school), await card(tx, w.school)];
      const pool = await offer(tx, w, { limitRule: "total_pool", maxRedemptions: 1 });
      const first = await confirmUse(tx, w, a.id, pool);
      expect(first).toMatchObject({ approved: true });
      expect(await confirmUse(tx, w, b2.id, pool)).toMatchObject({ approved: false, reason: "esgotado" });
      expect(await cancelSql(executorFor(tx), w.device, w.ana, redemptionIdOf(first), "Cliente desistiu")).toBe("ok");
      expect(await usesCounted(tx, pool)).toBe(0);
      expect(await confirmUse(tx, w, b2.id, pool)).toMatchObject({ approved: true });
    }));

  it("birthday offers only in the birth month; first-visit offers only before any use at the store", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const [monthRow] = await tx`select to_char(now() at time zone 'America/Sao_Paulo', 'MM') as month`;
      const month = monthRow!.month as string;
      const other = String(((Number(month) % 12) + 1)).padStart(2, "0");
      const birthday = await card(tx, w.school, { birthDate: `2000-${month}-10` });
      const notBirthday = await card(tx, w.school, { birthDate: `2000-${other}-10` });
      const promo = await offer(tx, w, { title: "Aniversário", offerType: "aniversario", limitRule: "per_year", limitQty: 1 });
      expect(await confirmUse(tx, w, notBirthday.id, promo)).toMatchObject({ approved: false, reason: "fora_do_horario", detail: "birthday" });
      expect(await confirmUse(tx, w, birthday.id, promo)).toMatchObject({ approved: true });

      const first = await offer(tx, w, { title: "Primeira visita", offerType: "primeira_visita", limitRule: "once_ever" });
      const newcomer = await card(tx, w.school);
      expect(await confirmUse(tx, w, newcomer.id, first)).toMatchObject({ approved: true });
      const regular = await card(tx, w.school);
      await confirmUse(tx, w, regular.id, await offer(tx, w, { title: "Comum", limitRule: "unlimited" }));
      expect(await confirmUse(tx, w, regular.id, first)).toMatchObject({ approved: false, reason: "limite_atingido", detail: "first_visit" });
      expect(await confirmUse(tx, w, birthday.id, first)).toMatchObject({ approved: false, detail: "first_visit" }); // already used the birthday offer here
    }));

  it("weekday, hours and dates are read in the SCHOOL's clock; flash offers not started yet are refused", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const m = await card(tx, w.school);
      const [clock] = await tx`select extract(dow from now() at time zone 'America/Sao_Paulo')::int as dow, (extract(hour from now() at time zone 'America/Sao_Paulo') * 60 + extract(minute from now() at time zone 'America/Sao_Paulo'))::int as minutes`;
      const { dow, minutes } = clock as { dow: number; minutes: number };
      const otherDays = [0, 1, 2, 3, 4, 5, 6].filter((d) => d !== dow);
      expect(await confirmUse(tx, w, m.id, await offer(tx, w, { title: "Outro dia", weekdays: otherDays }))).toMatchObject({ approved: false, reason: "fora_do_horario" });
      const hh = (n: number) => `${String(Math.floor((((n % 1440) + 1440) % 1440) / 60)).padStart(2, "0")}:${String((((n % 1440) + 1440) % 1440) % 60).padStart(2, "0")}`;
      const noon = minutes < 700 ? { from: hh(minutes + 120), to: hh(minutes + 180) } : { from: hh(minutes - 180), to: hh(minutes - 120) };
      if (Number(noon.from.replace(":", "")) < Number(noon.to.replace(":", ""))) {
        expect(await confirmUse(tx, w, m.id, await offer(tx, w, { title: "Outro horário", ...noon }))).toMatchObject({ approved: false, reason: "fora_do_horario" });
      }
      const soon = new Date(Date.now() + 86_400_000).toISOString();
      expect(await confirmUse(tx, w, m.id, await offer(tx, w, { title: "Relâmpago futuro", offerType: "relampago", startsAt: soon, endsAt: new Date(Date.now() + 2 * 86_400_000).toISOString() }))).toMatchObject({ approved: false, reason: "fora_do_horario" });
    }));

  it("a request for a random offer id is just 'not found'", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const m = await card(tx, w.school);
      expect(await confirmUse(tx, w, m.id, randomUUID())).toEqual({ rejected: "benefit_not_found" });
    }));
});

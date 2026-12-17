import { afterAll, describe, expect, it } from "vitest";
import { cancelSql } from "@/modules/counter/infrastructure/counter-sql";
import { sql, withRollback, type Tx } from "../support/db";
import { card, confirmUse, counterWorld, executorFor, lookupCards, offer, redemptionIdOf, usesCounted, verdictOf, type CounterWorld } from "../support/counter";

/** D149 — the five newer offer types at the counter: the verdict at lookup and confirm, the stock, and the progressive saving. Every test rolls back. */
afterAll(() => sql.end({ timeout: 2 }));

const DAY_SECONDS = 86_400;
const ago = (tx: Tx, benefitId: string, seconds: number) => tx`update app.redemptions set created_at = created_at - make_interval(secs => ${seconds}) where benefit_id = ${benefitId}`;

/** One offer of `type`, built as a permanent one and then turned into its type in a single statement (the DB checks run once, at the end). */
async function typed(tx: Tx, w: CounterWorld, type: string, columns: { winback?: number; every?: number; bigger?: number }, extra: Parameters<typeof offer>[2] = {}) {
  const id = await offer(tx, w, { limitRule: "unlimited", ...extra });
  await tx`update app.benefits set offer_type = ${type}::app.offer_type, winback_days = ${columns.winback ?? null}, progressive_every = ${columns.every ?? null},
                  progressive_discount_value = ${columns.bigger ?? null} where id = ${id}`;
  return id;
}

describe("reconquista", () => {
  it("refuses a card that never used the store, and one that came back too recently, saying when it fits", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const winback = await typed(tx, w, "reconquista", { winback: 60 }, { title: "Volta" });
      const common = await offer(tx, w, { title: "Comum", limitRule: "unlimited" });
      const newcomer = await card(tx, w.school);
      expect(await confirmUse(tx, w, newcomer.id, winback)).toMatchObject({ approved: false, reason: "limite_atingido", nextAt: null, detail: { kind: "winback", days: 60 } });

      const regular = await card(tx, w.school);
      await confirmUse(tx, w, regular.id, common);
      await ago(tx, common, 59 * DAY_SECONDS + 23 * 3600);
      const [lookup] = await lookupCards(tx, w, { code: regular.member_code });
      expect(verdictOf(lookup!, winback)).toMatchObject({ ok: false, reason: "limite_atingido", detail: { kind: "winback", days: 60 } });
      expect(await confirmUse(tx, w, regular.id, winback)).toMatchObject({ approved: false, detail: { kind: "winback", days: 60 } });
      expect(await usesCounted(tx, winback)).toBe(0);
    }));

  it("accepts a card whose last use at the store is 60 days old or more, and counts it", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const winback = await typed(tx, w, "reconquista", { winback: 60 }, { title: "Volta" });
      const common = await offer(tx, w, { title: "Comum", limitRule: "unlimited" });
      const away = await card(tx, w.school);
      await confirmUse(tx, w, away.id, common);
      await ago(tx, common, 60 * DAY_SECONDS + 60); // the boundary day, a minute past it
      expect(await confirmUse(tx, w, away.id, winback)).toMatchObject({ approved: true, duplicate: false });
      expect(await usesCounted(tx, winback)).toBe(1);
      // The use just made is the new last visit: the offer closes again until another 60 days pass.
      await ago(tx, winback, 11);
      expect(await confirmUse(tx, w, away.id, winback)).toMatchObject({ approved: false, detail: { kind: "winback", days: 60 } });
    }));
});

describe("estoque_limitado", () => {
  it("sells out at N, and a cancellation within 24 h gives the unit back", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const stock = await typed(tx, w, "estoque_limitado", {}, { title: "Primeiros dois", maxRedemptions: 2 });
      const [a, b, c] = [await card(tx, w.school), await card(tx, w.school), await card(tx, w.school)];
      const first = await confirmUse(tx, w, a.id, stock);
      expect(first).toMatchObject({ approved: true });
      expect(await confirmUse(tx, w, b.id, stock)).toMatchObject({ approved: true });
      expect(await usesCounted(tx, stock)).toBe(2);
      expect(await confirmUse(tx, w, c.id, stock)).toMatchObject({ approved: false, reason: "esgotado" });
      expect(await cancelSql(executorFor(tx), w.device, w.ana, redemptionIdOf(first), "Cliente desistiu")).toBe("ok");
      expect(await usesCounted(tx, stock)).toBe(1);
      expect(await confirmUse(tx, w, c.id, stock)).toMatchObject({ approved: true });
    }));
});

describe("evento", () => {
  const at = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

  it("is refused before it starts (with the date), inside it is fine, after it ends it is over", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const m = await card(tx, w.school);
      const soon = await typed(tx, w, "evento", {}, { title: "Em breve", startsAt: at(2), endsAt: at(9) });
      const live = await typed(tx, w, "evento", {}, { title: "Agora", startsAt: at(-1), endsAt: at(5) });
      const over = await typed(tx, w, "evento", {}, { title: "Acabou", startsAt: at(-9), endsAt: at(-1) });
      expect(await confirmUse(tx, w, m.id, soon)).toMatchObject({ approved: false, reason: "fora_do_horario", nextAt: expect.any(String) });
      expect(await confirmUse(tx, w, m.id, over)).toMatchObject({ approved: false, reason: "promocao_encerrada" });
      expect(await confirmUse(tx, w, m.id, live)).toMatchObject({ approved: true });
    }));
});

describe("horario_morto", () => {
  it("works only on the chosen weekdays", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const m = await card(tx, w.school);
      const [clock] = await tx`select extract(dow from now() at time zone 'America/Sao_Paulo')::int as dow`;
      const dow = (clock as { dow: number }).dow;
      const today = await typed(tx, w, "horario_morto", {}, { title: "Hoje", weekdays: [dow] });
      const otherDays = await typed(tx, w, "horario_morto", {}, { title: "Outros dias", weekdays: [0, 1, 2, 3, 4, 5, 6].filter((d) => d !== dow) });
      expect(await confirmUse(tx, w, m.id, otherDays)).toMatchObject({ approved: false, reason: "fora_do_horario" });
      expect(await confirmUse(tx, w, m.id, today)).toMatchObject({ approved: true });
    }));
});

describe("progressiva", () => {
  it("every Nth use of this card gets the bigger value: shown at lookup, recorded at confirm, never from the browser", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const progressive = await typed(tx, w, "progressiva", { every: 3, bigger: 30 }, { title: "A cada 3", discountValue: 10 });
      const m = await card(tx, w.school);
      const other = await card(tx, w.school);
      const saved: number[] = [];
      for (let n = 1; n <= 4; n += 1) {
        const [lookup] = await lookupCards(tx, w, { code: m.member_code });
        const line = lookup!.offers.find((o) => o.benefitId === progressive)!;
        expect(line.note).toBe(n === 3 ? "3º uso: desconto maior, 30%" : null);
        expect(line.discountText).toBe(n === 3 ? "30% de desconto" : "10% de desconto");
        expect(line.rulesText).toContain("A cada 3 usos, o próximo tem 30% de desconto");
        const use = await confirmUse(tx, w, m.id, progressive, { purchaseCents: 10_000 });
        saved.push("approved" in use && use.approved ? use.saving.savedCents : -1);
        await ago(tx, progressive, 60);
      }
      expect(saved).toEqual([1000, 1000, 3000, 1000]);
      expect((await tx`select saved_amount::text as s, discount_amount::text as d from app.redemptions where benefit_id = ${progressive} order by created_at`).map((r) => r.s)).toEqual(["10.00", "10.00", "30.00", "10.00"]);
      // Another card counts on its own.
      expect(await confirmUse(tx, w, other.id, progressive, { purchaseCents: 10_000 })).toMatchObject({ saving: { savedCents: 1000 } });
    }));

  it("a cancelled use does not count: the Nth comes back", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const progressive = await typed(tx, w, "progressiva", { every: 2, bigger: 50 }, { title: "A cada 2", discountValue: 10 });
      const m = await card(tx, w.school);
      const first = await confirmUse(tx, w, m.id, progressive, { purchaseCents: 10_000 });
      await ago(tx, progressive, 60);
      expect(await cancelSql(executorFor(tx), w.device, w.ana, redemptionIdOf(first), "Lançado errado")).toBe("ok");
      // Only a cancelled use before it: this one is the 1st again, not the 2nd.
      expect(await confirmUse(tx, w, m.id, progressive, { purchaseCents: 10_000 })).toMatchObject({ saving: { savedCents: 1000 } });
      await ago(tx, progressive, 60);
      expect(await confirmUse(tx, w, m.id, progressive, { purchaseCents: 10_000 })).toMatchObject({ saving: { savedCents: 5000 } });
    }));

  it("a fixed progressive discount never exceeds the purchase", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const progressive = await typed(tx, w, "progressiva", { every: 2, bigger: 20 }, { title: "Reais", discountType: "fixed", discountValue: 5 });
      const m = await card(tx, w.school);
      await confirmUse(tx, w, m.id, progressive, { purchaseCents: 1500 });
      await ago(tx, progressive, 60);
      expect(await confirmUse(tx, w, m.id, progressive, { purchaseCents: 1500 })).toMatchObject({ saving: { savedCents: 1500 } });
    }));
});

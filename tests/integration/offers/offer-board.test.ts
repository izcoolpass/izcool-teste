import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildOfferBoard } from "@/modules/counter/application/offer-board";
import { markOffersSeenSql, offerBoardSql } from "@/modules/counter/infrastructure/offer-board-sql";
import { benefitInput } from "@/modules/offers/domain/benefit";
import { createBenefitSql, reviewBenefitSql, setBenefitStatusSql, updateBenefitSql } from "@/modules/offers/infrastructure/benefit-sql";
import { closeDatabase } from "@/shared/infrastructure/db/connection";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { testUserIds } from "../support/auth-users";
import { executorFor } from "../support/counter";
import { asUser, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createBenefit, createPartner, createPartnership, createSchool, createStaff } from "../support/fixtures";

/** D166 — the attendant's Parcerias page, read from the real audit trail of each offer. Every test rolls back. */
let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(async () => {
  await closeDatabase();
  await sql.end({ timeout: 2 });
});

const input = (title: string) => benefitInput.parse({
  partnershipId: "", title, description: "", terms: "", offerType: "permanente", discountType: "percent", discountValue: "20", audience: "alunos,funcionarios,dependentes_alunos,dependentes_funcionarios",
  limitRule: "per_day", limitQty: "1", limitScope: "member", cooldownHours: "", weekdays: "0,1,2,3,4,5,6", validFromTime: "", validToTime: "", startsAt: "", endsAt: "", maxRedemptions: "",
});
const as = <T>(tx: Tx, id: string, work: (e: SqlExecutor) => Promise<T>) => asUser(tx, id, (sp) => work(executorFor(sp)));

async function world(tx: Tx) {
  const [owner, admin] = users as [string, string];
  await createAccount(tx, owner);
  await createAccount(tx, admin);
  const [school, partner, other] = [await createSchool(tx), await createPartner(tx), await createPartner(tx)];
  await tx`update app.school_settings set promo_approval_mode = 'manual' where school_id = ${school}`;
  await assignRole(tx, owner, "partner_owner", { partnerId: partner });
  await assignRole(tx, admin, "school_admin", { schoolId: school });
  const partnership = await createPartnership(tx, school, partner);
  await createBenefit(tx, await createPartnership(tx, school, other), school, other); // another store's offer never shows
  const staff = { id: await createStaff(tx, partner), name: "Atendente", locationId: null };
  const board = async () => buildOfferBoard(await offerBoardSql(executorFor(tx), partner, staff), new Date());
  const create = async (title: string) => {
    const r = await as(tx, owner, (e) => createBenefitSql(e, partner, { ...input(title), partnershipId: partnership }));
    if (typeof r === "string") throw new Error(r);
    return r.id;
  };
  const review = (id: string, decision: "approved" | "rejected") => as(tx, admin, (e) => reviewBenefitSql(e, school, id, decision, decision === "rejected" ? "Desconto abaixo do combinado." : null));
  return { owner, school, partner, partnership, staff, board, create, review };
}

describe("offer board (D166)", () => {
  it("follows an offer from approval to edit to pause, and never shows another store's", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const id = await w.create("Almoço 20%");
      expect((await w.board()).changes).toEqual([]); // waiting for the school: not news for the counter
      await w.review(id, "approved");
      const fresh = await w.board();
      expect(fresh.schools.map((s) => s.offers.map((e) => [e.offer.title, e.change?.kind]))).toEqual([[["Almoço 20%", "new"]]]);

      await as(tx, w.owner, (e) => updateBenefitSql(e, w.partner, id, input("Almoço 25%")));
      expect((await w.board()).changes[0]?.change).toMatchObject({ kind: "removed", reason: "Mudou e espera a aprovação da instituição" });
      await w.review(id, "approved");
      expect((await w.board()).schools[0]?.offers).toHaveLength(1);

      await as(tx, w.owner, (e) => setBenefitStatusSql(e, w.partner, id, "paused"));
      const paused = await w.board();
      expect(paused.schools[0]?.offers).toEqual([]);
      expect(paused.changes.map((c) => c.change.reason)).toEqual(["Pausada pela loja"]);
    }));

  it("the mark is per attendant: one reading the page does not clear it for another", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await w.review(await w.create("Almoço 20%"), "approved");
      const colleague = { id: await createStaff(tx, w.partner), name: "Colega", locationId: null };
      await tx`update app.partner_staff set created_at = now() - interval '90 days' where partner_id = ${w.partner}`;
      await markOffersSeenSql(executorFor(tx), w.partner, w.staff);
      await tx`update app.partner_staff set offers_seen_at = clock_timestamp() where id = ${w.staff.id}`; // now() is the start of this one transaction
      expect((await w.board()).unseen).toBe(0);
      expect(buildOfferBoard(await offerBoardSql(executorFor(tx), w.partner, colleague), new Date()).unseen).toBe(1);
    }));
});

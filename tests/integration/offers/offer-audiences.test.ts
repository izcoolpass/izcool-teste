import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { catalogSql } from "@/modules/offers/infrastructure/catalog-queries";
import { closeDatabase } from "@/shared/infrastructure/db/connection";
import { AUDIENCE_GROUPS, type AudienceGroup } from "@/shared/domain/audience";
import { testUserIds } from "../support/auth-users";
import { executorFor } from "../support/counter";
import { asUser, attempt, CHECK_VIOLATION, expectPgError, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createBenefit, createMember, createPartner, createPartnership, createSchool } from "../support/fixtures";

/** D167 — the groups of an offer: the old column in step, the review rule, the push and the catalog. Every test rolls back. */
let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(async () => {
  await closeDatabase();
  await sql.end({ timeout: 2 });
});

async function world(tx: Tx) {
  const [owner, student, employee] = users as [string, string, string];
  for (const id of [owner, student, employee]) await createAccount(tx, id);
  const school = await createSchool(tx);
  const partner = await createPartner(tx);
  await assignRole(tx, owner, "partner_owner", { partnerId: partner });
  const partnership = await createPartnership(tx, school, partner);
  const benefit = await createBenefit(tx, partnership, school, partner);
  return { owner, student, employee, school, partner, benefit };
}
const row = async (tx: Tx, id: string) => (await tx<{ audience: string; audiences: string[]; approval: string }[]>`select audience::text, audiences, approval_status::text as approval from app.benefits where id = ${id}`)[0]!;

describe("offer audiences (D167)", () => {
  it("writing either column fills the other, so a version that reads the old one still works", () =>
    withRollback(async (tx) => {
      const { benefit } = await world(tx);
      expect(await row(tx, benefit)).toMatchObject({ audience: "todos", audiences: [...AUDIENCE_GROUPS] });
      await tx`update app.benefits set audience = 'funcionarios' where id = ${benefit}`;
      expect((await row(tx, benefit)).audiences).toEqual(["funcionarios", "dependentes_funcionarios"]);
      await tx`update app.benefits set audiences = array['dependentes_alunos'] where id = ${benefit}`;
      expect((await row(tx, benefit)).audience).toBe("alunos");
      for (const bad of ["{}", "{todos}"]) await expectPgError(attempt(tx, (sp) => sp`update app.benefits set audiences = ${bad}::text[] where id = ${benefit}`), CHECK_VIOLATION);
    }));

  it("leaving the dependents out is a change of terms: an approved offer goes back to review in manual mode", () =>
    withRollback(async (tx) => {
      const { owner, school, benefit } = await world(tx);
      await tx`update app.school_settings set promo_approval_mode = 'manual' where school_id = ${school}`;
      await asUser(tx, owner, (sp) => sp`update app.benefits set audiences = array['alunos', 'funcionarios'] where id = ${benefit}`);
      expect(await row(tx, benefit)).toMatchObject({ audience: "todos", approval: "pending" });
    }));

  it("the push of an offer reaches only its groups", () =>
    withRollback(async (tx) => {
      const { student, employee, school, partner, benefit } = await world(tx);
      await createMember(tx, school, { kind: "student", accountId: student });
      await createMember(tx, school, { kind: "employee", accountId: employee });
      await tx`update app.school_settings set weekly_push_cap = 5 where school_id = ${school}`;
      await tx`select app_private.queue_offer_push(${school}::uuid, ${partner}::uuid, ${benefit}::uuid, 'relampago'::app.offer_type, array['funcionarios', 'dependentes_alunos'], 'Combo', null)`;
      expect(await tx`select account_id from app.notifications where kind = 'offer_published' and account_id in ${tx([student, employee])}`).toEqual([{ account_id: employee }]);
    }));

  it("the catalog shows a card only the offers of its own group", () =>
    withRollback(async (tx) => {
      const { student, school, benefit } = await world(tx);
      await createMember(tx, school, { kind: "student", accountId: student });
      const sees = (group: AudienceGroup) => asUser(tx, student, async (sp) => (await catalogSql(executorFor(sp), [{ schoolId: school, group }], { q: "", category: "" })).map((o) => o.id));
      await tx`update app.benefits set audiences = array['alunos', 'dependentes_funcionarios'] where id = ${benefit}`;
      expect(await sees("alunos")).toEqual([benefit]);
      expect(await sees("dependentes_alunos")).toEqual([]);
      expect(await sees("dependentes_funcionarios")).toEqual([benefit]);
    }));
});

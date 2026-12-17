import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { changePartnershipSql } from "@/modules/partners/infrastructure/partner-sql";
import type { PartnershipStatusName } from "@/modules/partners/application/ports";
import { statisticsSql } from "@/modules/statistics/infrastructure/statistics-sql";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { testUserIds } from "../support/auth-users";
import { executorFor } from "../support/counter";
import { asUser, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createPartner, createPartnership, createSchool } from "../support/fixtures";

/** D142 follow-up: a pause, resume or end is told to the other side in the same transaction, never to anyone else. Every test rolls back. */
let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(() => sql.end({ timeout: 2 }));

const REASON = "Reforma da cantina até janeiro";
const as = <T>(tx: Tx, accountId: string, work: (exec: SqlExecutor) => Promise<T>) => asUser(tx, accountId, (sp) => work(executorFor(sp)));
const to = (target: PartnershipStatusName) => () => target;

/** School A ↔ store A (the parceria under test); store B also partners school A; school B partners store A. */
async function world(tx: Tx) {
  const [ownerA, ownerB, adminA, adminB, staffA] = users as [string, string, string, string, string];
  for (const u of [ownerA, ownerB, adminA, adminB, staffA]) await createAccount(tx, u);
  const schoolA = await createSchool(tx);
  const schoolB = await createSchool(tx);
  const partnerA = await createPartner(tx);
  const partnerB = await createPartner(tx);
  await assignRole(tx, ownerA, "partner_owner", { partnerId: partnerA });
  await assignRole(tx, ownerB, "partner_owner", { partnerId: partnerB });
  await assignRole(tx, adminA, "school_admin", { schoolId: schoolA });
  await assignRole(tx, adminB, "school_admin", { schoolId: schoolB });
  await assignRole(tx, staffA, "school_staff", { schoolId: schoolA });
  const partnership = await createPartnership(tx, schoolA, partnerA, "active");
  await createPartnership(tx, schoolA, partnerB, "active");
  await createPartnership(tx, schoolB, partnerA, "active");
  const [names] = await tx<{ school: string; store: string }[]>`
    select (select name from app.schools where id = ${schoolA}) as school, (select trade_name from app.partners where id = ${partnerA}) as store`;
  return { ownerA, ownerB, adminA, adminB, staffA, schoolA, schoolB, partnerA, partnerB, partnership, ...names! };
}

/** The notices of this world only (its schools were created in this transaction). */
const notices = (tx: Tx, w: { schoolA: string; schoolB: string }) =>
  tx<{ account_id: string; school_id: string; title: string; body: string; deep_link: string }[]>`
    select account_id, school_id, title, body, deep_link from app.notifications
     where kind = 'partnership_changed' and school_id in (${w.schoolA}, ${w.schoolB}) order by created_at, title`;

describe("partnership notice (D142)", () => {
  it("a school pause tells only the store's owner, with the school, the reason and the date, and a link to its parcerias", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      expect(await as(tx, w.adminA, (e) => changePartnershipSql(e, w.partnership, "school", to("paused"), REASON))).toEqual({ from: "active", to: "paused" });
      const sent = await notices(tx, w);
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({ account_id: w.ownerA, school_id: w.schoolA, deep_link: "/parceiro/instituicoes", title: `Parceria pausada: ${w.school}` });
      expect(sent[0]!.body).toContain(`A escola ${w.school} pausou a parceria em `);
      expect(sent[0]!.body).toContain(`Motivo: ${REASON}.`);
      expect(sent[0]!.body).toMatch(/\d{2}\/\d{2}\/\d{4} às \d{2}:\d{2}/);
      expect(sent[0]!.body).not.toContain("!");

      const [row] = await tx`select status_reason, status_changed_by, status_changed_at is not null as dated from app.partnerships where id = ${w.partnership}`;
      expect(row).toEqual({ status_reason: REASON, status_changed_by: "school", dated: true });
      const [history] = await tx`select reason, side from app.partnership_status_history where partnership_id = ${w.partnership} and status = 'paused'`;
      expect(history).toEqual({ reason: REASON, side: "school" });
    }));

  it("a store pause tells the school's coordination, never the other school or the secretaria", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await as(tx, w.ownerA, (e) => changePartnershipSql(e, w.partnership, "partner", to("paused"), REASON));
      const sent = await notices(tx, w);
      expect(sent.map((n) => n.account_id)).toEqual([w.adminA]);
      expect(sent[0]).toMatchObject({ deep_link: "/instituicao/parceiros", title: `Parceria pausada pela loja ${w.store}` });
      expect(sent[0]!.body).toContain(`Motivo: ${REASON}.`);
      const [row] = await tx`select status_changed_by from app.partnerships where id = ${w.partnership}`;
      expect(row!.status_changed_by).toBe("partner");
    }));

  it("resume and end are told to the store; the resume clears the reason; a company says empresa", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await tx`update app.schools set kind = 'company' where id = ${w.schoolA}`;
      await as(tx, w.adminA, (e) => changePartnershipSql(e, w.partnership, "school", to("paused"), REASON));
      await as(tx, w.adminA, (e) => changePartnershipSql(e, w.partnership, "school", to("active"), null));
      const [resumed] = await tx`select status_reason from app.partnerships where id = ${w.partnership}`;
      expect(resumed!.status_reason).toBeNull();
      await as(tx, w.adminA, (e) => changePartnershipSql(e, w.partnership, "school", to("ended"), "Contrato encerrado pela empresa"));
      const sent = await notices(tx, w);
      expect(sent.map((n) => n.account_id)).toEqual([w.ownerA, w.ownerA, w.ownerA]);
      const titles = sent.map((n) => n.title).sort();
      expect(titles).toEqual([`Parceria encerrada: ${w.school}`, `Parceria pausada: ${w.school}`, `Parceria retomada: ${w.school}`].sort());
      expect(sent.every((n) => n.body.startsWith(`A empresa ${w.school} `))).toBe(true);
      expect(sent.find((n) => n.title.startsWith("Parceria encerrada"))!.body).toContain("Motivo: Contrato encerrado pela empresa.");
    }));

  it("the reason is set only with a status change; another store's owner reads neither the parceria nor its reason", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await as(tx, w.adminA, (e) => changePartnershipSql(e, w.partnership, "school", to("paused"), REASON));
      await asUser(tx, w.ownerA, (sp) => sp`update app.partnerships set status_reason = 'Outro motivo qualquer' where id = ${w.partnership}`);
      const [kept] = await tx`select status_reason from app.partnerships where id = ${w.partnership}`;
      expect(kept!.status_reason).toBe(REASON);
      const own = await asUser(tx, w.ownerA, (sp) => sp`select status_reason from app.partnerships where id = ${w.partnership}`);
      expect(own).toEqual([{ status_reason: REASON }]);
      const other = await asUser(tx, w.ownerB, (sp) => sp`select status_reason from app.partnerships where id = ${w.partnership}`);
      expect(other).toEqual([]);
      const inbox = await asUser(tx, w.ownerB, (sp) => sp`select id from app.notifications where kind = 'partnership_changed'`);
      expect(inbox).toEqual([]);
    }));

  it("the admin statistics count the pauses started in the period and who made them, with the reason in the list", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await as(tx, w.adminA, (e) => changePartnershipSql(e, w.partnership, "school", to("paused"), REASON));
      const [other] = await tx<{ id: string }[]>`select id from app.partnerships where school_id = ${w.schoolA} and partner_id = ${w.partnerB}`;
      await as(tx, w.ownerB, (e) => changePartnershipSql(e, other!.id, "partner", to("paused"), "Loja fechada para balanço"));
      const { pauses } = (await statisticsSql(executorFor(tx), "30d", { kind: "escola", id: w.schoolA }))!;
      expect(pauses).toMatchObject({ started: 2, startedByStore: 1 });
      expect(pauses.pausedNow.map((r) => ({ by: r.by, reason: r.reason })).sort((a, b) => a.by!.localeCompare(b.by!))).toEqual([
        { by: "partner", reason: "Loja fechada para balanço" },
        { by: "school", reason: REASON },
      ]);
    }));
});

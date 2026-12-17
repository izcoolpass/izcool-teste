import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { InboxScope } from "@/modules/notifications/domain/notification";
import { listInboxSql, unreadCountSql } from "@/modules/notifications/infrastructure/notification-queries";
import { closeDatabase } from "@/shared/infrastructure/db/connection";
import { testUserIds } from "../support/auth-users";
import { executorFor } from "../support/counter";
import { asUser, sql, withRollback, type Tx } from "../support/db";
import { createAccount, createMember, createSchool } from "../support/fixtures";

/** D145 (owner validation 2026-12-11): each profile sees its card's notices; a new dependent never opens on the holder's old inbox. */

let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(async () => {
  await closeDatabase();
  await sql.end({ timeout: 2 });
});

async function world(tx: Tx) {
  const [holderAccount, guardian] = users as [string, string];
  for (const id of [holderAccount, guardian]) await createAccount(tx, id);
  const school = await createSchool(tx);
  const holder = await createMember(tx, school, { kind: "employee", accountId: holderAccount });
  // Old notices of the holder's account, written before the dependent existed.
  await tx`insert into app.notifications (account_id, school_id, kind, title, body, created_at)
    values (${holderAccount}, ${school}, 'platform_notice', 'Comunicado antigo', 'Texto', now() - interval '2 days'),
           (${holderAccount}, null, 'monthly_report', 'Relatório do mês', 'Texto', now() - interval '2 days')`;
  const dep = await createMember(tx, school, { kind: "dependent" });
  await tx`update app.members set birth_date = (now() - interval '8 years')::date where id = ${dep.id}`;
  const [slot] = await tx<{ id: string }[]>`insert into app.dependent_slots (holder_member_id, school_id, holder_kind, slot_index, slot_type)
    values (${holder.id}, ${school}, 'employee', 1, 'free') returning id`;
  await tx`insert into app.dependent_links (member_id, school_id, slot_id, holder_member_id, relationship) values (${dep.id}, ${school}, ${slot!.id}, ${holder.id}, 'filho')`;
  await tx`update app.dependent_links set status = 'approved', decided_at = now() where member_id = ${dep.id}`; // the trigger tells the holder: "Dependente aprovado"
  return { holderAccount, guardian, school, holder, dep };
}

const titles = async (tx: Tx, scope: InboxScope) =>
  asUser(tx, scope.accountId, async (sp) => (await listInboxSql(executorFor(sp), scope, 1)).items.map((i) => i.title).sort());

describe("the inbox follows the active profile", () => {
  it("a card notice carries the card, shows in that card's profile and in the adult's own profile; the dependent profile starts at the approval", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await tx`update app.members set status = 'suspended' where id = ${w.dep.id}`; // notify_card: the holder of a minor is told
      const [row] = await tx<{ member_id: string }[]>`select member_id from app.notifications where account_id = ${w.holderAccount} and kind = 'card_status_changed'`;
      expect(row?.member_id).toBe(w.dep.id);

      const own: InboxScope = { accountId: w.holderAccount, memberId: w.holder.id, delegated: false };
      const dependent: InboxScope = { accountId: w.holderAccount, memberId: w.dep.id, delegated: true };
      const staff: InboxScope = { accountId: w.holderAccount, memberId: null, delegated: false };
      // Own card: the account notices and the dependent's card notice, never the staff-only report.
      expect(await titles(tx, own)).toEqual(["Carteirinha de Aluno: Carteirinha suspensa", "Comunicado antigo", "Dependente aprovado"]);
      // Dependent profile: its card notice and the account's from the approval on; the holder's older notices stay out.
      expect(await titles(tx, dependent)).toEqual(["Carteirinha de Aluno: Carteirinha suspensa", "Dependente aprovado"]);
      // Staff profile: account notices only (the report included).
      expect(await titles(tx, staff)).toEqual(["Comunicado antigo", "Dependente aprovado", "Relatório do mês"]);
      const unread = await asUser(tx, w.holderAccount, (sp) => unreadCountSql(executorFor(sp), w.holderAccount, dependent));
      expect(unread).toBe(2);
    }));

  it("an account notice written after the link shows in the delegated profile too", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await tx`insert into app.notifications (account_id, school_id, kind, title, body) values (${w.holderAccount}, ${w.school}, 'school_notice', 'Recado novo', 'Texto')`;
      expect(await titles(tx, { accountId: w.holderAccount, memberId: w.dep.id, delegated: true })).toEqual(["Dependente aprovado", "Recado novo"]);
    }));

  it("a guardian profile starts at the guardianship's activation", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const ward = await createMember(tx, w.school, {});
      await tx`insert into app.notifications (account_id, kind, title, body, created_at) values (${w.guardian}, 'platform_notice', 'Antes do vínculo', 'Texto', now() - interval '1 day')`;
      await tx`insert into app.guardianships (school_id, member_id, guardian_account_id, guardian_name, relationship, status, activated_at)
        values (${w.school}, ${ward.id}, ${w.guardian}, 'Responsável', 'other', 'active', now())`;
      await tx`insert into app.notifications (account_id, kind, title, body) values (${w.guardian}, 'platform_notice', 'Depois do vínculo', 'Texto')`;
      expect(await titles(tx, { accountId: w.guardian, memberId: ward.id, delegated: true })).toEqual(["Depois do vínculo"]);
      expect(await titles(tx, { accountId: w.guardian, memberId: null, delegated: false })).toEqual(["Antes do vínculo", "Depois do vínculo"]);
    }));
});

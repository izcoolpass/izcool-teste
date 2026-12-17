import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testUserIds } from "../support/auth-users";
import { counterWorld, offer, type CounterWorld } from "../support/counter";
import { asUser, CHECK_VIOLATION, expectPgError, PERMISSION_DENIED, sql, withRollback, attempt, type Tx } from "../support/db";
import { createAccount, createMember } from "../support/fixtures";

/** D152 — the NPS question is queued by a trigger on approved uses; the member answers through app.answer_nps; the answer is unlinked from the person. */

let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(() => sql.end({ timeout: 2 }));

interface UseOptions {
  status?: "approved" | "denied";
  courtesy?: boolean;
}

async function use(tx: Tx, w: CounterWorld, benefit: string, memberId: string | null, o: UseOptions = {}) {
  const status = o.status ?? "approved";
  await tx`
    insert into app.redemptions (school_id, partner_id, benefit_id, member_id, member_kind, staff_id, method, status, deny_reason, saved_amount, photo_confirmed, courtesy, courtesy_reason)
    values (${w.school}, ${w.partner}, ${status === "approved" ? benefit : null}, ${memberId}, 'student', ${w.ana.id}, 'member_code', ${status}::app.redemption_status,
            ${status === "denied" ? "limite_atingido" : null}::app.deny_reason, 10, true, ${o.courtesy ?? false}, ${o.courtesy ? "aluno_suspenso" : null}::app.deny_reason)`;
}

async function world(tx: Tx) {
  const [owner, other] = users as [string, string];
  await createAccount(tx, owner);
  await createAccount(tx, other);
  const w = await counterWorld(tx);
  const benefit = await offer(tx, w, { title: "Oferta NPS" });
  const member = await createMember(tx, w.school, { accountId: owner });
  return { w, benefit, member, owner, other };
}

const requests = (tx: Tx, account: string) =>
  tx<{ id: string; title: string; body: string; deep_link: string; read_at: Date | null }[]>`
    select id, title, body, deep_link, read_at from app.notifications where account_id = ${account} and kind = 'nps_request' order by created_at`;

describe("the question after a use", () => {
  it("an approved use by a card with a login queues one question and its pending response row", () =>
    withRollback(async (tx) => {
      const { w, benefit, member, owner } = await world(tx);
      await use(tx, w, benefit, member.id);
      const [question] = await requests(tx, owner);
      const [store] = await tx<{ trade_name: string }[]>`select trade_name from app.partners where id = ${w.partner}`;
      expect(question).toMatchObject({ title: `Você indicaria ${store!.trade_name}?`, body: "Toque numa nota de 0 a 10. Leva um segundo.", deep_link: "/carteirinha/notificacoes", read_at: null });
      const rows = await tx`select partner_id, school_id, score, answered_at from app.nps_responses where notification_id = ${question!.id}`;
      expect(rows).toEqual([{ partner_id: w.partner, school_id: w.school, score: null, answered_at: null }]);
      const asks = await tx`select partner_id from app.nps_asks where account_id = ${owner}`;
      expect(asks).toEqual([{ partner_id: w.partner }]);
    }));

  it("asks nothing for a denied use, a courtesy, a card without a login or a use with no card", () =>
    withRollback(async (tx) => {
      const { w, benefit, member, owner } = await world(tx);
      const anonymous = await createMember(tx, w.school, {});
      await use(tx, w, benefit, member.id, { status: "denied" });
      await use(tx, w, benefit, member.id, { courtesy: true });
      await use(tx, w, benefit, anonymous.id);
      await use(tx, w, benefit, null);
      expect(await requests(tx, owner)).toHaveLength(0);
      const [row] = await tx<{ n: number }[]>`select count(*)::int as n from app.nps_responses where partner_id = ${w.partner}`;
      expect(row!.n).toBe(0);
    }));

  it("asks once per account and store in 30 days, again after that, and per store", () =>
    withRollback(async (tx) => {
      const { w, benefit, member, owner } = await world(tx);
      await use(tx, w, benefit, member.id);
      await use(tx, w, benefit, member.id);
      await use(tx, w, benefit, member.id);
      expect(await requests(tx, owner)).toHaveLength(1);

      const second = await counterWorld(tx);
      const memberThere = await createMember(tx, second.school, { accountId: owner });
      await use(tx, second, await offer(tx, second), memberThere.id);
      expect(await requests(tx, owner)).toHaveLength(2);

      await tx`update app.nps_asks set asked_at = now() - interval '31 days' where account_id = ${owner}`;
      await use(tx, w, benefit, member.id);
      expect(await requests(tx, owner)).toHaveLength(3);
    }));
});

describe("answering", () => {
  it("fills the score once, unlinks it from the notice, marks the notice read, and a second answer changes nothing", () =>
    withRollback(async (tx) => {
      const { w, benefit, member, owner } = await world(tx);
      await use(tx, w, benefit, member.id);
      const [question] = await requests(tx, owner);
      const first = await asUser(tx, owner, (sp) => sp<{ s: string }[]>`select app.answer_nps(${question!.id}, 9) as s`);
      expect(first[0]!.s).toBe("ok");
      const again = await asUser(tx, owner, (sp) => sp<{ s: string }[]>`select app.answer_nps(${question!.id}, 2) as s`);
      expect(again[0]!.s).toBe("answered");
      const rows = await tx`select score, notification_id, answered_at = date_trunc('hour', answered_at) as coarse from app.nps_responses where partner_id = ${w.partner}`;
      expect(rows).toEqual([{ score: 9, notification_id: null, coarse: true }]);
      expect((await requests(tx, owner))[0]!.read_at).not.toBeNull();
    }));

  it("refuses another account, a notice of another kind and a score outside 0 to 10", () =>
    withRollback(async (tx) => {
      const { w, benefit, member, owner, other } = await world(tx);
      await use(tx, w, benefit, member.id);
      const [question] = await requests(tx, owner);
      const stranger = await asUser(tx, other, (sp) => sp<{ s: string }[]>`select app.answer_nps(${question!.id}, 10) as s`);
      expect(stranger[0]!.s).toBe("not_found");
      const [untouched] = await tx`select score from app.nps_responses where notification_id = ${question!.id}`;
      expect(untouched).toEqual({ score: null });

      const [notice] = await tx<{ id: string }[]>`insert into app.notifications (account_id, kind, title, body) values (${owner}, 'school_notice', 'Aviso', 'Texto do aviso') returning id`;
      const wrongKind = await asUser(tx, owner, (sp) => sp<{ s: string }[]>`select app.answer_nps(${notice!.id}, 5) as s`);
      expect(wrongKind[0]!.s).toBe("not_found");

      await expectPgError(asUser(tx, owner, (sp) => sp`select app.answer_nps(${question!.id}, 11)`), "22023");
      await expectPgError(asUser(tx, owner, (sp) => sp`select app.answer_nps(${question!.id}, -1)`), "22023");
    }));

  it("keeps sessions out of the table: no read, no write", () =>
    withRollback(async (tx) => {
      const { owner } = await world(tx);
      await expectPgError(asUser(tx, owner, (sp) => sp`select * from app.nps_responses`), PERMISSION_DENIED);
      await expectPgError(asUser(tx, owner, (sp) => sp`update app.nps_responses set score = 10`), PERMISSION_DENIED);
    }));
});

describe("the score outlives the member and the notice", () => {
  it("erasing the card and deleting the notice leave the answered row, which never pointed to them", () =>
    withRollback(async (tx) => {
      const { w, benefit, member, owner } = await world(tx);
      await use(tx, w, benefit, member.id);
      const [question] = await requests(tx, owner);
      await asUser(tx, owner, (sp) => sp`select app.answer_nps(${question!.id}, 8)`);
      await tx`delete from app.members where id = ${member.id}`;
      await tx`delete from app.notifications where id = ${question!.id}`;
      const rows = await tx`select notification_id, score from app.nps_responses where partner_id = ${w.partner}`;
      expect(rows).toEqual([{ notification_id: null, score: 8 }]);
    }));

  it("a failure inside the question never rolls back the use", () =>
    withRollback(async (tx) => {
      const { w, benefit, member, owner } = await world(tx);
      await tx`alter table app.nps_responses add constraint nps_test_block check (false) not valid`;
      await use(tx, w, benefit, member.id);
      const [row] = await tx<{ n: number }[]>`select count(*)::int as n from app.redemptions where member_id = ${member.id} and status = 'approved'`;
      expect(row!.n).toBe(1);
      expect(await requests(tx, owner)).toHaveLength(0);
    }));

  it("the table itself refuses a score outside 0 to 10, a score without its answer time and an answer still linked to its notice", () =>
    withRollback(async (tx) => {
      const { w, benefit, member, owner } = await world(tx);
      await expectPgError(attempt(tx, (sp) => sp`insert into app.nps_responses (partner_id, school_id, score, answered_at) values (${w.partner}, ${w.school}, 11, now())`), CHECK_VIOLATION);
      await expectPgError(attempt(tx, (sp) => sp`insert into app.nps_responses (partner_id, school_id, score) values (${w.partner}, ${w.school}, 7)`), CHECK_VIOLATION);
      await use(tx, w, benefit, member.id);
      const [question] = await requests(tx, owner);
      await expectPgError(attempt(tx, (sp) => sp`update app.nps_responses set score = 7, answered_at = now() where notification_id = ${question!.id}`), CHECK_VIOLATION);
    }));
});

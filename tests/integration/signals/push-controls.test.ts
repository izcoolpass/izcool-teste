import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testUserIds } from "../support/auth-users";
import { asUser, CHECK_VIOLATION, expectPgError, PERMISSION_DENIED, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createBenefit, createMember, createPartner, createPartnership, createSchool } from "../support/fixtures";

/**
 * D155 — push controls: platform pause and maximum cap, per-school cap and lock, the school notice with push (1 per week,
 * weekly cap per person), the offer push stamped with its send, and the delivery counters. Everything rolls back; the
 * single platform_push_settings row is only changed inside the test transaction.
 */

let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(async () => {
  await sql.end({ timeout: 2 });
});

async function world(tx: Tx) {
  const [sa, admin, s1, s2, outsider] = users as [string, string, string, string, string];
  for (const id of [sa, admin, s1, s2, outsider]) await createAccount(tx, id);
  await assignRole(tx, sa, "super_admin");
  const school = await createSchool(tx);
  const elsewhere = await createSchool(tx);
  await assignRole(tx, admin, "school_admin", { schoolId: school });
  await assignRole(tx, outsider, "school_admin", { schoolId: elsewhere });
  await createMember(tx, school, { accountId: s1 });
  await createMember(tx, school, { accountId: s2 });
  const partner = await createPartner(tx);
  const partnership = await createPartnership(tx, school, partner);
  const benefit = await createBenefit(tx, partnership, school, partner);
  return { sa, admin, s1, s2, outsider, school, elsewhere, partner, benefit };
}
type World = Awaited<ReturnType<typeof world>>;

const settings = (tx: Tx, set: string) => tx.unsafe(`update app.platform_push_settings set ${set}`);
const queue = async (tx: Tx, w: World, type = "relampago") =>
  Number((await tx<{ n: number }[]>`select app_private.queue_offer_push(${w.school}::uuid, ${w.partner}::uuid, ${w.benefit}::uuid, ${type}::app.offer_type, array['alunos','funcionarios','dependentes_alunos','dependentes_funcionarios'], 'Combo', null) as n`)[0]!.n);
const offerRows = (tx: Tx, accountId: string) =>
  tx<{ send_id: string | null }[]>`select send_id from app.notifications where account_id = ${accountId} and kind = 'offer_published'`;
const priorPushes = async (tx: Tx, w: World, accountId: string, n: number, kind: string) => {
  for (let i = 0; i < n; i += 1) {
    await tx`insert into app.notifications (account_id, school_id, kind, title, body, is_push, sent_at)
             values (${accountId}, ${w.school}, ${kind}::app.notification_kind, 'Antes', 'Texto', true, now())`;
  }
};
const schoolNotice = (tx: Tx, as: string, school: string, title: string, push: boolean) =>
  asUser(tx, as, (sp) => sp<{ status: string; recipients: number; push_queued: number }[]>`
    select status, recipients, push_queued from app.send_school_notice(${school}::uuid, ${title}, 'Sábado às 9h.', 'students', ${push})`);
const row = async (tx: Tx, accountId: string, title: string) =>
  (await tx<{ is_push: boolean; deep_link: string | null; send_id: string | null }[]>`select is_push, deep_link, send_id from app.notifications where account_id = ${accountId} and title = ${title}`)[0];

describe("platform switches", () => {
  it("only the super admin changes them; 'system' can never be paused; the cap stays 0..7; the change is audited", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const call = (as: string, sources: string[], cap: number) =>
        asUser(tx, as, (sp) => sp`select app.set_platform_push_settings(true, ${sp.array(sources)}::text[], ${cap}::smallint)`);
      await expectPgError(call(w.admin, [], 7), PERMISSION_DENIED);
      await expectPgError(call(w.sa, ["system"], 7), CHECK_VIOLATION);
      await expectPgError(call(w.sa, ["email"], 7), CHECK_VIOLATION);
      await expectPgError(call(w.sa, [], 8), CHECK_VIOLATION);
      await call(w.sa, ["offer", "school_notice"], 3);
      const [s] = await tx`select paused_all, paused_sources, max_weekly_cap, updated_by from app.platform_push_settings`;
      expect(s).toEqual({ paused_all: true, paused_sources: ["offer", "school_notice"], max_weekly_cap: 3, updated_by: w.sa });
      const [audit] = await tx<{ after: Record<string, unknown> }[]>`select after from app.audit_logs where action = 'platform_push_settings.changed' and actor_account_id = ${w.sa} order by seq desc limit 1`;
      expect(audit?.after).toMatchObject({ paused_all: true, max_weekly_cap: 3 });
    }));

  it("push_paused: a paused source or paused_all pauses everything but 'system'", () =>
    withRollback(async (tx) => {
      await settings(tx, "paused_all = false, paused_sources = array['birthday']");
      const paused = async (src: string) => (await tx<{ p: boolean }[]>`select app_private.push_paused(${src}) as p`)[0]!.p;
      expect([await paused("birthday"), await paused("offer"), await paused("system")]).toEqual([true, false, false]);
      await settings(tx, "paused_all = true");
      expect([await paused("offer"), await paused("winback"), await paused("system")]).toEqual([true, true, false]);
    }));

  it("the effective cap is the smaller of the school's and the platform's", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const cap = async () => (await tx<{ c: number }[]>`select app_private.effective_push_cap(${w.school}::uuid) as c`)[0]!.c;
      await tx`update app.school_settings set weekly_push_cap = 5 where school_id = ${w.school}`;
      await settings(tx, "max_weekly_cap = 2");
      expect(await cap()).toBe(2);
      await settings(tx, "max_weekly_cap = 7");
      expect(await cap()).toBe(5);
      await tx`update app.school_settings set weekly_push_cap = 1 where school_id = ${w.school}`;
      expect(await cap()).toBe(1);
    }));
});

describe("school cap and lock", () => {
  const editCap = (tx: Tx, as: string, school: string, cap: number) =>
    asUser(tx, as, (sp) => sp`update app.school_settings set weekly_push_cap = ${cap} where school_id = ${school}`);

  it("the school edits its cap up to the platform maximum, never past it", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await editCap(tx, w.admin, w.school, 3);
      await settings(tx, "max_weekly_cap = 4");
      await editCap(tx, w.admin, w.school, 4);
      await expectPgError(editCap(tx, w.admin, w.school, 5), PERMISSION_DENIED);
    }));

  it("the super admin sets and locks it (audited); a locked school can neither edit it nor unlock it", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const set = (as: string, school: string, cap: number, locked: boolean) =>
        asUser(tx, as, (sp) => sp`select app.set_school_push_cap(${school}::uuid, ${cap}::smallint, ${locked})`);
      await expectPgError(set(w.admin, w.school, 1, true), PERMISSION_DENIED);
      await expectPgError(set(w.sa, w.school, 9, true), "22023");
      await set(w.sa, w.school, 1, true);
      expect((await tx`select weekly_push_cap, push_cap_locked from app.school_settings where school_id = ${w.school}`)[0]).toEqual({ weekly_push_cap: 1, push_cap_locked: true });
      const [audit] = await tx<{ after: Record<string, unknown> }[]>`select after from app.audit_logs where action = 'school_push_cap.changed' and school_id = ${w.school}`;
      expect(audit?.after).toEqual({ weekly_push_cap: 1, push_cap_locked: true });
      await expectPgError(editCap(tx, w.admin, w.school, 2), PERMISSION_DENIED);
      await expectPgError(asUser(tx, w.admin, (sp) => sp`update app.school_settings set push_cap_locked = false where school_id = ${w.school}`), PERMISSION_DENIED);
      await set(w.sa, w.school, 2, false);
      await editCap(tx, w.admin, w.school, 3);
    }));
});

describe("offer push", () => {
  it("is stamped with its send (source, store title, counts) and every notice carries the send id", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      expect(await queue(tx, w)).toBe(2);
      const ids = [...(await offerRows(tx, w.s1)), ...(await offerRows(tx, w.s2))].map((r) => r.send_id);
      expect(new Set(ids).size).toBe(1);
      const [send] = await tx`select source, school_id, partner_id, benefit_id, recipients, push_queued, delivered from app.notification_sends where id = ${ids[0]!}`;
      expect(send).toEqual({ source: "offer", school_id: w.school, partner_id: w.partner, benefit_id: w.benefit, recipients: 2, push_queued: 2, delivered: 0 });
    }));

  it("queues nothing and leaves no send row while its source is paused; the other sources are unaffected", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await settings(tx, "paused_sources = array['offer']");
      expect(await queue(tx, w)).toBe(0);
      expect((await tx`select 1 from app.notification_sends where benefit_id = ${w.benefit}`).length).toBe(0);
      await settings(tx, "paused_sources = array['birthday']");
      expect(await queue(tx, w)).toBe(2);
      await settings(tx, "paused_sources = '{}', paused_all = true");
      expect(await queue(tx, w, "reconquista")).toBe(0);
    }));

  it("pausing drops what was already queued: unpausing sends nothing late, and the held rows stop counting in the cap", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      expect(await queue(tx, w)).toBe(2);
      const pause = (sources: string[]) => asUser(tx, w.sa, (sp) => sp`select app.set_platform_push_settings(false, ${sp.array(sources)}::text[], 7::smallint)`);
      await pause(["offer"]);
      await pause([]);
      const left = await tx<{ is_push: boolean; sent_at: string | null }[]>`
        select is_push, sent_at from app.notifications where account_id in (${w.s1}, ${w.s2}) and kind = 'offer_published'`;
      expect(left).toHaveLength(2);
      expect(left.every((r) => !r.is_push && r.sent_at === null)).toBe(true);
    }));

  it("the platform maximum caps it and system notices do not count toward the cap", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await priorPushes(tx, w, w.s1, 2, "system_notice");
      await priorPushes(tx, w, w.s2, 2, "platform_notice");
      expect(await queue(tx, w)).toBe(1); // s1 still has room (system notices are outside the cap), s2 is at the cap of 2
      expect(await offerRows(tx, w.s1)).toHaveLength(1);
      expect(await offerRows(tx, w.s2)).toHaveLength(0);
      await settings(tx, "max_weekly_cap = 0");
      expect(await queue(tx, w, "evento")).toBe(0);
    }));
});

describe("school notice with push", () => {
  it("1 push notice per school per week, the weekly cap per person, and inbox only for the rest", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await priorPushes(tx, w, w.s1, 2, "offer_published"); // s1 is at the school's default cap of 2
      expect(await schoolNotice(tx, w.admin, w.school, "Push-1", true)).toEqual([{ status: "ok", recipients: 2, push_queued: 1 }]);
      expect(await row(tx, w.s2, "Push-1")).toMatchObject({ is_push: true, deep_link: "/avisos" });
      const capped = await row(tx, w.s1, "Push-1");
      expect(capped).toMatchObject({ is_push: false, deep_link: null });
      const [send] = await tx`select source, recipients, push_queued, skipped_cap from app.notification_sends where id = ${capped!.send_id!}`;
      expect(send).toEqual({ source: "school_notice", recipients: 2, push_queued: 1, skipped_cap: 1 });
      const [notice] = await tx`select with_push, send_id from app.school_notices where title = 'Push-1'`;
      expect(notice).toEqual({ with_push: true, send_id: capped!.send_id });
      // A second push notice in the week is refused and writes nothing; a notice without push still goes.
      expect(await schoolNotice(tx, w.admin, w.school, "Push-2", true)).toEqual([{ status: "push_cap", recipients: 0, push_queued: 0 }]);
      expect((await tx`select 1 from app.notifications where title = 'Push-2'`).length).toBe(0);
      expect(await schoolNotice(tx, w.admin, w.school, "Plain-1", false)).toEqual([{ status: "ok", recipients: 2, push_queued: 0 }]);
      const plain = await row(tx, w.s2, "Plain-1");
      expect(plain).toMatchObject({ is_push: false, deep_link: null });
      expect(plain!.send_id).not.toBeNull(); // inbox-only notices get a send row too, so reads are countable
      // Another school is not affected by this school's week.
      expect((await schoolNotice(tx, w.outsider, w.elsewhere, "Elsewhere", true))[0]?.status).toBe("empty");
    }));

  it("respects the person's preference and the school's effective cap; system notices are outside the cap", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await tx`update app.accounts set notification_prefs = jsonb_set(notification_prefs, '{school_notices}', 'false') where id = ${w.s1}`;
      await priorPushes(tx, w, w.s2, 5, "system_notice");
      expect(await schoolNotice(tx, w.admin, w.school, "Pref-1", true)).toEqual([{ status: "ok", recipients: 2, push_queued: 1 }]);
      expect((await row(tx, w.s1, "Pref-1"))?.is_push).toBe(false);
      expect((await row(tx, w.s2, "Pref-1"))?.is_push).toBe(true);
    }));

  it("a paused type sends the notice to the inbox only and does not use up the week's push notice", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await settings(tx, "paused_sources = array['school_notice']");
      expect(await schoolNotice(tx, w.admin, w.school, "Pause-1", true)).toEqual([{ status: "ok", recipients: 2, push_queued: 0 }]);
      expect((await tx`select with_push from app.school_notices where title = 'Pause-1'`)[0]).toEqual({ with_push: false });
      await settings(tx, "paused_sources = '{}'");
      expect(await schoolNotice(tx, w.admin, w.school, "Pause-2", true)).toEqual([{ status: "ok", recipients: 2, push_queued: 2 }]);
    }));

  it("only the school_admin of that school sends", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await expectPgError(schoolNotice(tx, w.outsider, w.school, "Nope", true), PERMISSION_DENIED);
      await expectPgError(schoolNotice(tx, w.sa, w.school, "Nope", true), PERMISSION_DENIED);
    }));
});

describe("delivery counters and signals", () => {
  const newSend = async (tx: Tx) =>
    (await tx<{ id: string }[]>`insert into app.notification_sends (source, title) values ('platform_notice', 'Contagem') returning id`)[0]!.id;
  const counters = async (tx: Tx, id: string) =>
    (await tx`select devices_targeted, delivered, failed, removed, displayed, clicked from app.notification_sends where id = ${id}`)[0];

  it("record_send_delivery adds per send in one statement and refuses arrays of different lengths", () =>
    withRollback(async (tx) => {
      const a = await newSend(tx);
      const b = await newSend(tx);
      await tx`select app_private.record_send_delivery(array[${a}, ${b}]::uuid[], array[3, 1], array[2, 1], array[1, 0], array[0, 0])`;
      await tx`select app_private.record_send_delivery(array[${a}]::uuid[], array[2], array[2], array[0], array[1])`;
      expect(await counters(tx, a)).toMatchObject({ devices_targeted: 5, delivered: 4, failed: 1, removed: 1 });
      expect(await counters(tx, b)).toMatchObject({ devices_targeted: 1, delivered: 1, failed: 0, removed: 0 });
      await expectPgError(tx.savepoint((sp) => sp`select app_private.record_send_delivery(array[${a}]::uuid[], array[1, 2], array[1], array[1], array[1])`), "22023");
    }));

  it("record_send_signal counts displayed and clicked; an unknown id is a no-op; another signal is refused", () =>
    withRollback(async (tx) => {
      const id = await newSend(tx);
      await tx`select app_private.record_send_signal(${id}::uuid, 'displayed')`;
      await tx`select app_private.record_send_signal(${id}::uuid, 'displayed')`;
      await tx`select app_private.record_send_signal(${id}::uuid, 'clicked')`;
      await tx`select app_private.record_send_signal('00000000-0000-4000-8000-0000000000bb'::uuid, 'clicked')`;
      expect(await counters(tx, id)).toMatchObject({ displayed: 2, clicked: 1 });
      await expectPgError(tx.savepoint((sp) => sp`select app_private.record_send_signal(${id}::uuid, 'opened')`), "22023");
    }));

  it("sessions cannot reach the accounting, the notice recipients or the sends table", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const id = await newSend(tx);
      await expectPgError(asUser(tx, w.sa, (sp) => sp`select app_private.record_send_signal(${id}::uuid, 'clicked')`), PERMISSION_DENIED);
      await expectPgError(asUser(tx, w.sa, (sp) => sp`select * from app.notification_sends`), PERMISSION_DENIED);
      await expectPgError(asUser(tx, w.sa, (sp) => sp`select * from app.platform_push_settings`), PERMISSION_DENIED);
    }));

  it("send_is_paused (what the sender checks at claim time) follows the pause, and never holds 'system' or an unlinked row", () =>
    withRollback(async (tx) => {
      const offer = (await tx<{ id: string }[]>`insert into app.notification_sends (source, title) values ('offer', 'Oferta') returning id`)[0]!.id;
      const system = (await tx<{ id: string }[]>`insert into app.notification_sends (source, title) values ('system', 'Sistema') returning id`)[0]!.id;
      const paused = async (id: string | null) => (await tx<{ p: boolean }[]>`select app_private.send_is_paused(${id}::uuid) as p`)[0]!.p;
      expect([await paused(offer), await paused(system), await paused(null)]).toEqual([false, false, false]);
      await settings(tx, "paused_sources = array['offer']");
      expect([await paused(offer), await paused(system), await paused(null)]).toEqual([true, false, false]);
      await settings(tx, "paused_all = true");
      expect(await paused(system)).toBe(false);
    }));
});

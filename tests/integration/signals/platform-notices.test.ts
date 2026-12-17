import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testUserIds } from "../support/auth-users";
import { asUser, expectPgError, PERMISSION_DENIED, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createMember, createNetwork, createPartner, createPartnership, createSchool } from "../support/fixtures";

/**
 * D155 — super admin notices. Recipients come from one definer function; the send is one definer function guarded by
 * is_super_admin(). The TEST database keeps history, so "all" is only ever checked by containment and every title is unique.
 */

let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(async () => {
  await sql.end({ timeout: 2 });
});

async function world(tx: Tx) {
  const [sa, s1, e1, schoolAdmin, staff, s2, networkAdmin, owner, otherOwner, guardian] = users as [string, string, string, string, string, string, string, string, string, string];
  for (const id of users.slice(0, 10)) await createAccount(tx, id);
  const network = await createNetwork(tx);
  const schoolA = await createSchool(tx, { networkId: network });
  const schoolB = await createSchool(tx);
  await assignRole(tx, sa, "super_admin");
  await assignRole(tx, schoolAdmin, "school_admin", { schoolId: schoolA });
  await assignRole(tx, staff, "school_staff", { schoolId: schoolA });
  await assignRole(tx, networkAdmin, "network_admin", { networkId: network });
  const partner = await createPartner(tx);
  const otherPartner = await createPartner(tx);
  await createPartnership(tx, schoolA, partner);
  await assignRole(tx, owner, "partner_owner", { partnerId: partner });
  await assignRole(tx, otherOwner, "partner_owner", { partnerId: otherPartner });
  await createMember(tx, schoolA, { accountId: s1 });
  await createMember(tx, schoolA, { kind: "employee", accountId: e1 });
  await createMember(tx, schoolB, { accountId: s2 });
  const minor = await createMember(tx, schoolA, {});
  await tx`update app.members set birth_date = (now() - interval '10 years')::date where id = ${minor.id}`;
  await tx`insert into app.guardianships (school_id, member_id, guardian_account_id, guardian_name, relationship, status, activated_at)
    values (${schoolA}, ${minor.id}, ${guardian}, 'Responsável', 'other', 'active', now())`;
  return { sa, s1, e1, schoolAdmin, staff, s2, networkAdmin, owner, otherOwner, guardian, network, schoolA, schoolB, partner };
}

const recipients = async (tx: Tx, audience: object) =>
  new Set((await tx<{ x: string }[]>`select x from app_private.staff_and_member_recipients(${JSON.stringify(audience)}::text::jsonb) x`).map((r) => r.x));

const send = (tx: Tx, as: string, kind: string, title: string, audience: object, link: string | null = null) =>
  asUser(tx, as, (sp) => sp<{ status: string; recipients: number; push_queued: number }[]>`
    select status, recipients, push_queued from app.send_platform_notice(${kind}, ${title}, 'Texto do aviso.', ${link}, ${JSON.stringify(audience)}::text::jsonb)`);

const notice = async (tx: Tx, accountId: string, title: string) =>
  (await tx<{ kind: string; is_push: boolean; deep_link: string | null; send_id: string | null }[]>`
    select kind::text, is_push, deep_link, send_id from app.notifications where account_id = ${accountId} and title = ${title}`)[0];

describe("platform audience", () => {
  it("schools: members, guardians of minors, school staff and the owners of linked stores; nobody elsewhere, never a super admin", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const got = await recipients(tx, { scope: "schools", ids: [w.schoolA] });
      expect(got).toEqual(new Set([w.s1, w.e1, w.guardian, w.schoolAdmin, w.staff, w.owner]));
    }));

  it("roles narrow it: students bring their guardians along; staff roles bring no member", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      expect(await recipients(tx, { scope: "schools", ids: [w.schoolA], roles: ["student"] })).toEqual(new Set([w.s1, w.guardian]));
      expect(await recipients(tx, { scope: "schools", ids: [w.schoolA], roles: ["employee"] })).toEqual(new Set([w.e1]));
      expect(await recipients(tx, { scope: "schools", ids: [w.schoolA], roles: ["school_admin", "partner_owner"] })).toEqual(new Set([w.schoolAdmin, w.owner]));
    }));

  it("network: its schools and its network admin, not another school", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const got = await recipients(tx, { scope: "network", ids: [w.network] });
      expect(got).toEqual(new Set([w.s1, w.e1, w.guardian, w.schoolAdmin, w.staff, w.owner, w.networkAdmin]));
      expect(await recipients(tx, { scope: "network", ids: [w.network], roles: ["network_admin"] })).toEqual(new Set([w.networkAdmin]));
    }));

  it("partner: its owners only (no members); account: exactly that active account and the roles are ignored", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      expect(await recipients(tx, { scope: "partner", ids: [w.partner] })).toEqual(new Set([w.owner]));
      expect(await recipients(tx, { scope: "partner", ids: [w.partner], roles: ["student"] })).toEqual(new Set());
      expect(await recipients(tx, { scope: "account", ids: [w.s1], roles: ["employee"] })).toEqual(new Set([w.s1]));
      await tx`update app.accounts set status = 'suspended' where id = ${w.s1}`;
      expect(await recipients(tx, { scope: "account", ids: [w.s1] })).toEqual(new Set());
      expect(await recipients(tx, { scope: "schools", ids: [w.schoolA], roles: ["student"] })).toEqual(new Set([w.guardian]));
    }));

  it("all reaches every school, network and store owner but never a super admin", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const got = await recipients(tx, { scope: "all" });
      for (const id of [w.s1, w.s2, w.networkAdmin, w.owner, w.otherOwner, w.schoolAdmin]) expect(got.has(id)).toBe(true);
      expect(got.has(w.sa)).toBe(false);
    }));

  it("the preview counts accounts and the devices they saved; only the super admin asks", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await tx`insert into app.push_subscriptions (account_id, endpoint, p256dh, auth_secret) values (${w.s1}, ${"https://fcm.googleapis.com/fcm/send/" + w.s1}, ${"B" + "x".repeat(86)}, ${"y".repeat(22)})`;
      const audience = JSON.stringify({ scope: "account", ids: [w.s1] });
      const [row] = await asUser(tx, w.sa, (sp) => sp`select accounts, devices from app.platform_notice_audience(${audience}::text::jsonb)`);
      expect(row).toEqual({ accounts: 1, devices: 1 });
      await expectPgError(asUser(tx, w.schoolAdmin, (sp) => sp`select * from app.platform_notice_audience(${audience}::text::jsonb)`), PERMISSION_DENIED);
    }));
});

describe("sending", () => {
  const settings = (tx: Tx, set: string) => tx.unsafe(`update app.platform_push_settings set ${set}`);

  it("Sistema ignores pause, preference and cap, and does not use up the cap of a Comunicado", () =>
    withRollback(async (tx: Tx) => {
      const w = await world(tx);
      await settings(tx, "paused_all = true, max_weekly_cap = 0");
      await tx`update app.accounts set notification_prefs = jsonb_set(notification_prefs, '{school_notices}', 'false') where id = ${w.s1}`;
      expect(await send(tx, w.sa, "system", "Sis-1", { scope: "account", ids: [w.s1] }, "/carteirinha")).toEqual([{ status: "ok", recipients: 1, push_queued: 1 }]);
      expect(await notice(tx, w.s1, "Sis-1")).toMatchObject({ kind: "system_notice", is_push: true, deep_link: "/carteirinha" });
      await settings(tx, "paused_all = false, max_weekly_cap = 1");
      await tx`update app.accounts set notification_prefs = jsonb_set(notification_prefs, '{school_notices}', 'true') where id = ${w.s1}`;
      expect(await send(tx, w.sa, "notice", "Com-1", { scope: "account", ids: [w.s1] })).toEqual([{ status: "ok", recipients: 1, push_queued: 1 }]);
      expect(await notice(tx, w.s1, "Com-1")).toMatchObject({ kind: "platform_notice", is_push: true, deep_link: "/avisos" });
      // The cap of 1 is spent by the Comunicado: the next one is inbox only and the send row says so.
      expect(await send(tx, w.sa, "notice", "Com-2", { scope: "account", ids: [w.s1] })).toEqual([{ status: "ok", recipients: 1, push_queued: 0 }]);
      const row = await notice(tx, w.s1, "Com-2");
      expect(row?.is_push).toBe(false);
      const [stats] = await tx`select source, recipients, push_queued, skipped_cap, delivered from app.notification_sends where id = ${row!.send_id}`;
      expect(stats).toEqual({ source: "platform_notice", recipients: 1, push_queued: 0, skipped_cap: 1, delivered: 0 });
    }));

  it("a Comunicado respects the preference and the pause: inbox only, still delivered to the inbox", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await tx`update app.accounts set notification_prefs = jsonb_set(notification_prefs, '{school_notices}', 'false') where id = ${w.s1}`;
      expect(await send(tx, w.sa, "notice", "Pref-1", { scope: "account", ids: [w.s1] })).toEqual([{ status: "ok", recipients: 1, push_queued: 0 }]);
      expect((await notice(tx, w.s1, "Pref-1"))?.is_push).toBe(false);
      await settings(tx, "paused_sources = array['platform_notice']");
      expect(await send(tx, w.sa, "notice", "Paused-1", { scope: "account", ids: [w.e1] })).toEqual([{ status: "ok", recipients: 1, push_queued: 0 }]);
      expect((await notice(tx, w.e1, "Paused-1"))?.is_push).toBe(false);
      expect(await send(tx, w.sa, "system", "Paused-2", { scope: "account", ids: [w.e1] })).toEqual([{ status: "ok", recipients: 1, push_queued: 1 }]);
    }));

  it("the send row and the audit row carry the counts and the audience but not the text; nobody to tell writes nothing", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await send(tx, w.sa, "notice", "Audit-1", { scope: "schools", ids: [w.schoolA], roles: ["employee"] });
      const row = await notice(tx, w.e1, "Audit-1");
      const [audit] = await tx<{ after: Record<string, unknown> }[]>`select after from app.audit_logs where action = 'platform_notice.sent' and (after ->> 'send_id') = ${row!.send_id}`;
      expect(audit?.after).toMatchObject({ kind: "notice", recipients: 1, push_queued: 1, audience: { scope: "schools", roles: ["employee"] } });
      expect(JSON.stringify(audit?.after)).not.toContain("Texto do aviso");
      const ghost = "00000000-0000-4000-8000-0000000000aa";
      expect(await send(tx, w.sa, "notice", "Ghost-1", { scope: "account", ids: [ghost] })).toEqual([{ status: "empty", recipients: 0, push_queued: 0 }]);
      expect((await tx`select 1 from app.notification_sends where title = 'Ghost-1'`).length).toBe(0);
    }));

  it("is refused for everyone who is not the super admin, and refuses invalid input", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const audience = { scope: "account", ids: [w.s1] };
      for (const who of [w.schoolAdmin, w.networkAdmin, w.owner, w.s1]) {
        await expectPgError(send(tx, who, "notice", "Nope-1", audience), PERMISSION_DENIED);
      }
      await expectPgError(send(tx, w.sa, "other", "Valid title", audience), "22023");
      await expectPgError(send(tx, w.sa, "notice", "x", audience), "22023");
      await expectPgError(send(tx, w.sa, "notice", "Valid title", audience, "//evil.com"), "22023");
      await expectPgError(send(tx, w.sa, "notice", "Valid title", { scope: "everyone" }), "22023");
      await expectPgError(send(tx, w.sa, "notice", "Valid title", { scope: "schools", ids: [] }), "22023");
      await expectPgError(send(tx, w.sa, "notice", "Valid title", { scope: "all", roles: ["super_admin"] }), "22023");
    }));
});

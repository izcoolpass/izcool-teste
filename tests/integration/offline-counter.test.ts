import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DeviceActor, OfflineDeps, OfflineUse } from "@/modules/counter/application/ports";
import { shapeSnapshot, syncOfflineUses } from "@/modules/counter/application/offline";
import { attendantSql } from "@/modules/counter/infrastructure/counter-sql";
import { counterDigests } from "@/modules/counter/infrastructure/digests";
import { normaliseOfflineCode } from "@/modules/counter/domain/offline";
import { hashCode, newSnapshotKey, signSyncToken, verifySyncToken } from "@/modules/counter/infrastructure/offline-crypto";
import { notifyRefusedSql, recordSyncSql, snapshotDataSql, syncItemSql } from "@/modules/counter/infrastructure/offline-sql";
import { testUserIds } from "./support/auth-users";
import { card, confirmUse, counterWorld, executorFor, linkDependent, offer, type CounterWorld } from "./support/counter";
import { asUser, expectPgError, PERMISSION_DENIED, sql, withRollback, type Tx } from "./support/db";
import { assignRole, createAccount, createPartnership, createSchool, hex64 } from "./support/fixtures";

/** D156 — the offline counter: snapshot, sync, idempotency, notifications, flag and receipts. Every test rolls back; counts are scoped to own rows. */
let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(() => sql.end({ timeout: 2 }));

/** The TEST database keeps history: a link code (10 chars of a-km-np-z2-9) must be unique per call. */
const linkCode = () => Array.from({ length: 10 }, () => "abcdefghjkmnpqrstuvwxyz23456789"[Math.floor(Math.random() * 31)]).join("");

async function world(tx: Tx, options: { enabled?: boolean } = {}) {
  const w = await counterWorld(tx);
  if (options.enabled !== false) await tx`update app.partners set offline_counter_enabled = true where id = ${w.partner}`;
  const [link] = await tx<{ id: string }[]>`insert into app.counter_links (partner_id, code) values (${w.partner}, ${linkCode()}) returning id`;
  const [dev] = await tx<{ id: string }[]>`insert into app.counter_devices (partner_id, link_id, token_digest) values (${w.partner}, ${link!.id}, ${hex64()}) returning id`;
  for (const staff of [w.ana.id, w.bia.id]) await tx`insert into app.counter_device_staff (device_id, staff_id, partner_id) values (${dev!.id}, ${staff}, ${w.partner})`;
  const device: DeviceActor = { deviceId: dev!.id, linkId: link!.id, requestIp: null, partnerId: w.partner };
  return { ...w, device, ex: executorFor(tx) };
}
type W = Awaited<ReturnType<typeof world>>;

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const use = (_w: W, code: string, benefitId: string, extra: Partial<OfflineUse> = {}): OfflineUse => {
  const normalised = normaliseOfflineCode(code);
  return { clientId: randomUUID(), code, benefitId, at: minutesAgo(5), purchaseCents: null, inputDigest: normalised ? counterDigests.input({ kind: "member_code", code: normalised }) : null, ...extra };
};
const sync = (tx: Tx, w: W, item: OfflineUse, outOfWindow = false) => syncItemSql(executorFor(tx), w.device, w.ana, item, outOfWindow);
const redemptionOf = async (tx: Tx, w: Pick<CounterWorld, "partner">, code: string) =>
  (await tx`select status::text as status, deny_reason::text as reason, offline_validated, photo_confirmed, synced_at is not null as synced, created_at from app.redemptions where partner_id = ${w.partner} and member_code = ${code}`);
const attemptsOf = (tx: Tx, w: Pick<CounterWorld, "partner">) =>
  tx`select method::text as method, found from app.redemption_attempts where partner_id = ${w.partner} order by id`;

/** The use cases wired to the rolled-back transaction: real token, real digests, real SQL; a fake limiter and event sink. */
function appDeps(tx: Tx) {
  const ex = executorFor(tx);
  const events: Array<Record<string, unknown>> = [];
  const deps = {
    store: { attendant: (partnerId: string, staffId: string, deviceId: string | null) => attendantSql(ex, partnerId, staffId, deviceId) },
    shifts: { read: async () => null, write: async () => undefined, clear: async () => undefined },
    now: () => Date.now(),
    limiter: { hit: async () => ({ allowed: true, retryAfterSeconds: 0 }), peek: async () => ({ allowed: true, retryAfterSeconds: 0 }) },
    events: { record: async (e: Record<string, unknown>) => void events.push(e) },
    inputDigest: counterDigests.input,
    offline: {
      snapshotData: (d: DeviceActor) => snapshotDataSql(ex, d),
      syncItem: (d: DeviceActor, a: Parameters<typeof syncItemSql>[2], i: OfflineUse, o: boolean) => syncItemSql(ex, d, a, i, o),
      notifyRefused: (d: DeviceActor, schoolId: string, count: number, body: string) => notifyRefusedSql(ex, d, schoolId, count, body),
      recordSync: (d: DeviceActor, c: { approved: number; refused: number; duplicates: number }) => recordSyncSql(ex, d, c),
    },
    newSnapshotKey, hashCode, signSyncToken, verifySyncToken,
  } as unknown as OfflineDeps;
  return { deps, events };
}

/** A batch the way the device sends it: the token of a list issued 30 minutes ago for this attendant. */
function batch(w: W, items: OfflineUse[], extra: { issuedAt?: string; shiftEndsAt?: string; signedShiftEndsAt?: string; deviceId?: string; token?: string; staffId?: string } = {}) {
  const issuedAt = extra.issuedAt ?? minutesAgo(30);
  const shiftEndsAt = extra.shiftEndsAt ?? minutesAgo(-120);
  const staffId = extra.staffId ?? w.ana.id;
  return {
    syncToken: extra.token ?? signSyncToken(extra.deviceId ?? w.device.deviceId, staffId, issuedAt, extra.signedShiftEndsAt ?? shiftEndsAt), issuedAt, shiftEndsAt, staffId,
    items: items.map(({ inputDigest: _digest, ...i }) => i),
  };
}

describe("snapshot", () => {
  it("lists only eligible cards, first name only, never CPF, full name or ids", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const good = await card(tx, w.school);
      const employee = await card(tx, w.school, { kind: "employee" });
      await card(tx, w.school, { status: "suspended" });
      await card(tx, w.school, { photo: "none" });
      await card(tx, w.school, { validUntil: "2020-01-01" });
      const pending = await card(tx, w.school, { kind: "dependent" });
      const holder = await card(tx, w.school);
      await linkDependent(tx, w.school, holder.id, pending.id, "pending");
      const offSchool = await createSchool(tx);
      await card(tx, offSchool); // a school without a parceria with this store
      const b = await offer(tx, w);
      await tx`update app.members set full_name = 'Primeiro Sobrenome' where school_id = ${w.school}`;
      const data = await snapshotDataSql(w.ex, w.device);
      expect(data).not.toBeNull();
      expect(data!.cards.every((c) => c.firstName === "Primeiro")).toBe(true);
      const codes = data!.cards.map((c) => c.code).sort();
      expect(codes).toEqual([good.member_code, employee.member_code, holder.member_code].sort());
      expect(data!.cards.find((c) => c.code === employee.member_code)!.kind).toBe("employee");
      const view = shapeSnapshot({ hashCode }, data!, "a2V5");
      const text = JSON.stringify(view);
      expect(text).not.toMatch(/cpf|member_id|full_name|Sobrenome/i);
      expect(view.members.every((m) => m.n === "Primeiro")).toBe(true);
      expect(view.members.every((m) => Object.keys(m).sort().join() === "h,k,n,s,v")).toBe(true);
      expect(view.offers.map((o) => o.benefitId)).toEqual([b]);
    }));

  it("cuts the first name at a non-breaking space too (the name goes in as a parameter)", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const a = await card(tx, w.school);
      const b = await card(tx, w.school);
      await tx`update app.members set full_name = ${"Primeiro\u00a0Sobrenome"} where id = ${a.id}`;
      await tx`update app.members set full_name = ${"  Primeiro   Sobrenome Final "} where id = ${b.id}`;
      const data = await snapshotDataSql(w.ex, w.device);
      expect(data!.cards.map((c) => c.firstName)).toEqual(["Primeiro", "Primeiro"]);
    }));

  it("a dependent takes its holder's kind", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const holder = await card(tx, w.school, { kind: "employee" });
      const dep = await card(tx, w.school, { kind: "dependent" });
      // Only students get slots at creation (an employee holder gets them on demand): open one by hand.
      await tx`insert into app.dependent_slots (holder_member_id, school_id, slot_index, slot_type, holder_kind) values (${holder.id}, ${w.school}, 1, 'free', 'employee')`;
      await linkDependent(tx, w.school, holder.id, dep.id);
      const data = await snapshotDataSql(w.ex, w.device);
      expect(data!.cards.find((c) => c.code === dep.member_code)!.kind).toBe("employee");
    }));

  it("answers nothing (disabled) when the store flag is off or the store is not active", () =>
    withRollback(async (tx) => {
      const off = await world(tx, { enabled: false });
      await card(tx, off.school);
      expect(await snapshotDataSql(off.ex, off.device)).toBeNull();
      const on = await world(tx);
      await tx`select set_config('app.partner_status_change', 'allowed', true)`;
      await tx`update app.partners set status = 'paused' where id = ${on.partner}`;
      expect(await snapshotDataSql(on.ex, on.device)).toBeNull();
    }));
});

describe("sync", () => {
  it("approves a valid use: offline row at the use's instant, counted, photo not confirmed, receipt written", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const m = await card(tx, w.school);
      const b = await offer(tx, w);
      const item = use(w, m.member_code.toLowerCase(), b);
      expect(await sync(tx, w, item)).toEqual({ clientId: item.clientId, result: "approved", duplicate: false });
      const [r] = await redemptionOf(tx, w, m.member_code);
      expect(r).toMatchObject({ status: "approved", reason: null, offline_validated: true, photo_confirmed: false, synced: true });
      expect(Math.abs(new Date(r!.created_at).getTime() - Date.parse(item.at))).toBeLessThan(1000);
      expect((await tx`select redemptions_count as n from app.benefits where id = ${b}`)[0]!.n).toBe(1);
      expect((await tx`select result, redemption_id is not null as has from app.offline_sync_receipts where partner_id = ${w.partner}`)[0]).toEqual({ result: "approved", has: true });
    }));

  it("refuses a suspended card as offline_invalidated with the reason, and does not count it", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const m = await card(tx, w.school, { status: "suspended" });
      const b = await offer(tx, w);
      expect(await sync(tx, w, use(w, m.member_code, b))).toMatchObject({ result: "refused", reason: "aluno_suspenso" });
      expect((await redemptionOf(tx, w, m.member_code))[0]).toMatchObject({ status: "offline_invalidated", reason: "aluno_suspenso", offline_validated: true });
      expect((await tx`select redemptions_count as n from app.benefits where id = ${b}`)[0]!.n).toBe(0);
    }));

  it("refuses over the per-day limit (history as of now) and answers the second use of the batch", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const m = await card(tx, w.school);
      const b = await offer(tx, w, { limitRule: "per_day", limitQty: 1 });
      expect(await sync(tx, w, use(w, m.member_code, b, { at: minutesAgo(10) }))).toMatchObject({ result: "approved" });
      expect(await sync(tx, w, use(w, m.member_code, b, { at: minutesAgo(5) }))).toMatchObject({ result: "refused", reason: "limite_atingido" });
      // a counter use already made today also blocks it
      const m2 = await card(tx, w.school);
      await confirmUse(tx, w, m2.id, b);
      expect(await sync(tx, w, use(w, m2.member_code, b))).toMatchObject({ result: "refused", reason: "limite_atingido" });
    }));

  it("judges the weekday window by the use's own instant", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const m = await card(tx, w.school);
      const dow = Number((await tx`select extract(dow from (now() at time zone 'America/Sao_Paulo'))::int as d`)[0]!.d);
      const other = (dow + 3) % 7;
      const b = await offer(tx, w, { weekdays: [other] });
      expect(await sync(tx, w, use(w, m.member_code, b))).toMatchObject({ result: "refused", reason: "fora_do_horario" });
    }));

  it("refuses a use older than 24 h (offline_expired), keeping a row for a known card", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const m = await card(tx, w.school);
      const b = await offer(tx, w);
      expect(await sync(tx, w, use(w, m.member_code, b, { at: minutesAgo(25 * 60) }), true)).toMatchObject({ result: "refused", reason: "offline_expired" });
      expect((await redemptionOf(tx, w, m.member_code))[0]).toMatchObject({ status: "offline_invalidated", reason: "offline_expired" });
    }));

  it("an unknown code leaves only the receipt (no redemption row)", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const b = await offer(tx, w);
      const item = use(w, "ZZZ-22222", b);
      expect(await sync(tx, w, item)).toMatchObject({ result: "refused", reason: "nao_encontrado" });
      expect((await tx`select count(*)::int as n from app.redemptions where partner_id = ${w.partner}`)[0]!.n).toBe(0);
      expect((await tx`select reason from app.offline_sync_receipts where partner_id = ${w.partner} and client_id = ${item.clientId}`)[0]).toEqual({ reason: "nao_encontrado" });
      expect(await attemptsOf(tx, w)).toEqual([{ method: "member_code", found: false }]);
    }));

  it("a replay answers the first result and writes nothing more", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const m = await card(tx, w.school);
      const b = await offer(tx, w, { limitRule: "unlimited" });
      const item = use(w, m.member_code, b);
      await sync(tx, w, item);
      expect(await sync(tx, w, item)).toEqual({ clientId: item.clientId, result: "approved", duplicate: true });
      expect((await redemptionOf(tx, w, m.member_code)).length).toBe(1);
      expect((await tx`select redemptions_count as n from app.benefits where id = ${b}`)[0]!.n).toBe(1);
      await recordSyncSql(w.ex, w.device, { approved: 1, refused: 0, duplicates: 1 });
      expect((await tx`select count(*)::int as n from app.audit_logs where action = 'counter.offline_synced' and partner_id = ${w.partner}`)[0]!.n).toBe(1);
    }));
});

describe("sync of a whole batch", () => {
  it("a wrong token, another device's token, another attendant's token or a stale list refuse the batch before any card is read", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const m = await card(tx, w.school);
      const b = await offer(tx, w);
      const { deps } = appDeps(tx);
      const item = use(w, m.member_code, b);
      const forged = await syncOfflineUses(deps, w.device, batch(w, [item], { token: "k1.forged-token-value" }));
      const foreign = await syncOfflineUses(deps, w.device, batch(w, [item], { deviceId: randomUUID() }));
      const otherStaff = await syncOfflineUses(deps, w.device, { ...batch(w, [item]), staffId: w.bia.id });
      const stale = await syncOfflineUses(deps, w.device, batch(w, [item], { issuedAt: minutesAgo(25 * 60) }));
      const tampered = await syncOfflineUses(deps, w.device, batch(w, [item], { shiftEndsAt: minutesAgo(-600), signedShiftEndsAt: minutesAgo(-120) }));
      for (const r of [forged, foreign, otherStaff, stale, tampered]) expect(r).toMatchObject({ success: false, error: { code: "UNAUTHENTICATED" } });
      // nothing leaked: no lookups logged, no row, no receipt
      expect(await attemptsOf(tx, w)).toEqual([]);
      expect((await tx`select count(*)::int as n from app.redemptions where partner_id = ${w.partner}`)[0]!.n).toBe(0);
      expect((await tx`select count(*)::int as n from app.offline_sync_receipts where partner_id = ${w.partner}`)[0]!.n).toBe(0);
    }));

  it("an attendant revoked from the device refuses the whole batch (even with a valid token)", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const m = await card(tx, w.school);
      const b = await offer(tx, w);
      const { deps } = appDeps(tx);
      await tx`update app.counter_device_staff set revoked_at = now() where device_id = ${w.device.deviceId} and staff_id = ${w.ana.id}`;
      expect(await syncOfflineUses(deps, w.device, batch(w, [use(w, m.member_code, b)]))).toMatchObject({ success: false, error: { code: "UNAUTHENTICATED" } });
      expect(await attemptsOf(tx, w)).toEqual([]);
    }));

  it("a use dated before its list was issued is refused as offline_expired", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const m = await card(tx, w.school);
      const b = await offer(tx, w);
      const { deps } = appDeps(tx);
      const r = await syncOfflineUses(deps, w.device, batch(w, [use(w, m.member_code, b, { at: minutesAgo(40) })], { issuedAt: minutesAgo(30) }));
      expect(r).toMatchObject({ success: true, data: { approved: 0, refused: 1, results: [{ result: "refused", reason: "offline_expired" }] } });
    }));

  it("a use after the shift's end is refused as offline_expired, one before it stands", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const m = await card(tx, w.school);
      const m2 = await card(tx, w.school);
      const b = await offer(tx, w, { limitRule: "unlimited" });
      const { deps } = appDeps(tx);
      const late = use(w, m.member_code, b, { at: minutesAgo(5) });
      const ok = use(w, m2.member_code, b, { at: minutesAgo(25) });
      const r = await syncOfflineUses(deps, w.device, batch(w, [ok, late], { issuedAt: minutesAgo(30), shiftEndsAt: minutesAgo(10) }));
      expect(r).toMatchObject({ success: true, data: { approved: 1, refused: 1 } });
      if (!r.success) throw new Error("unreachable");
      expect(r.data.results.find((x) => x.clientId === late.clientId)).toMatchObject({ result: "refused", reason: "offline_expired" });
      expect(r.data.results.find((x) => x.clientId === ok.clientId)).toMatchObject({ result: "approved" });
    }));

  it("uses registered under a valid token still sync after the store flag is turned off; every item is a logged lookup", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const m = await card(tx, w.school);
      const b = await offer(tx, w, { limitRule: "unlimited" });
      const { deps } = appDeps(tx);
      const known = use(w, m.member_code, b);
      const unknown = use(w, "ZZZ-33333", b);
      const token = batch(w, [known, unknown]);
      await tx`update app.partners set offline_counter_enabled = false where id = ${w.partner}`;
      const r = await syncOfflineUses(deps, w.device, token);
      expect(r).toMatchObject({ success: true, data: { approved: 1, refused: 1 } });
      expect((await attemptsOf(tx, w)).map((a) => a.found).sort()).toEqual([false, true]);
      expect(await snapshotDataSql(executorFor(tx), w.device)).toBeNull(); // but no NEW list while it is off
    }));

  it("an ended parceria answers not-found like the online lookup (no row, no school notified)", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const m = await card(tx, w.school);
      const b = await offer(tx, w);
      await tx`update app.partnerships set status = 'ended' where id = ${w.partnership}`;
      expect(await sync(tx, w, use(w, m.member_code, b))).toMatchObject({ result: "refused", reason: "nao_encontrado" });
      expect((await redemptionOf(tx, w, m.member_code)).length).toBe(0);
    }));

  it("blocks the batch past the store's miss limit and raises the critical event", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const b = await offer(tx, w);
      const { deps, events } = appDeps(tx);
      for (let i = 0; i < 5; i += 1) await tx`insert into app.redemption_attempts (partner_id, staff_id, input_digest, method, found) values (${w.partner}, ${w.ana.id}, ${hex64()}, 'member_code', false)`;
      const r = await syncOfflineUses(deps, w.device, batch(w, [use(w, "ZZZ-33333", b)]));
      expect(r).toMatchObject({ success: false, error: { code: "RATE_LIMITED" } });
      expect(events).toContainEqual(expect.objectContaining({ kind: "counter.scan_blocked", severity: "critical" }));
      expect((await tx`select count(*)::int as n from app.offline_sync_receipts where partner_id = ${w.partner}`)[0]!.n).toBe(0);
    }));

  it("the per-day limit holds across midnight: one use yesterday online + an offline item dated yesterday is refused", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const m = await card(tx, w.school);
      const b = await offer(tx, w, { limitRule: "per_day", limitQty: 1 });
      const [t] = await tx`select (date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo') as start`;
      const todayStart = (t!.start as Date).getTime();
      await tx`insert into app.redemptions (created_at, school_id, partner_id, benefit_id, member_id, member_kind, member_code, staff_id, method, status, photo_confirmed)
        values (${new Date(todayStart - 12 * 3_600_000).toISOString()}::timestamptz, ${w.school}, ${w.partner}, ${b}, ${m.id}, 'student', ${m.member_code}, ${w.ana.id}, 'member_code', 'approved', true)`;
      const item = use(w, m.member_code, b, { at: new Date(todayStart - 60_000).toISOString() });
      expect(await sync(tx, w, item)).toMatchObject({ result: "refused", reason: "limite_atingido" });
    }));

  it("refusals of a batch become ONE notification per school, to that school's admins and the store's owners only, with no name or CPF", () =>
    withRollback(async (tx) => {
      const [owner, otherOwner, adminA, adminB, otherAdmin] = users as [string, string, string, string, string];
      for (const u of [owner, otherOwner, adminA, adminB, otherAdmin]) await createAccount(tx, u);
      const w = await world(tx);
      const schoolB = await createSchool(tx);
      await createPartnership(tx, schoolB, w.partner);
      const otherPartner = (await tx<{ id: string }[]>`insert into app.partners (trade_name, category_id, status) values ('Outra', 'alimentacao', 'active') returning id`)[0]!.id;
      const otherSchool = await createSchool(tx);
      await createPartnership(tx, otherSchool, otherPartner);
      await assignRole(tx, owner, "partner_owner", { partnerId: w.partner });
      await assignRole(tx, otherOwner, "partner_owner", { partnerId: otherPartner });
      await assignRole(tx, adminA, "school_admin", { schoolId: w.school });
      await assignRole(tx, adminB, "school_admin", { schoolId: schoolB });
      await assignRole(tx, otherAdmin, "school_admin", { schoolId: otherSchool });
      const a1 = await card(tx, w.school, { status: "suspended" });
      const a2 = await card(tx, w.school, { status: "suspended" });
      const b1 = await card(tx, schoolB, { status: "suspended" });
      const ben = await offer(tx, w);
      const { deps } = appDeps(tx);
      const sent = batch(w, [use(w, a1.member_code, ben, { at: minutesAgo(9) }), use(w, a2.member_code, ben, { at: minutesAgo(8) }), use(w, b1.member_code, ben, { at: minutesAgo(7) })]);
      const r = await syncOfflineUses(deps, w.device, sent);
      expect(r).toMatchObject({ success: true, data: { approved: 0, refused: 3 } });
      const all = [owner, otherOwner, adminA, adminB, otherAdmin];
      const rows = await tx`select account_id, body, title, is_push, send_id from app.notifications where kind = 'offline_invalidated' and account_id in ${tx(all)}`;
      const per = (id: string) => rows.filter((x) => x.account_id === id);
      expect(per(owner)).toHaveLength(2); // one per school
      expect(per(adminA)).toHaveLength(1);
      expect(per(adminB)).toHaveLength(1);
      expect(per(otherOwner)).toHaveLength(0);
      expect(per(otherAdmin)).toHaveLength(0);
      const bodyA = per(adminA)[0]!.body as string;
      expect(bodyA.startsWith("2 uso(s) offline recusado(s): ")).toBe(true);
      expect(bodyA).toContain(`${a1.member_code} (carteirinha suspensa)`);
      expect(bodyA).toContain(a2.member_code);
      expect(bodyA).not.toContain(b1.member_code);
      expect(per(adminB)[0]!.body).toBe(`1 uso(s) offline recusado(s): ${b1.member_code} (carteirinha suspensa)`);
      expect(per(adminA)[0]!.title).toBe("Usos offline recusados");
      expect(per(adminA)[0]!.is_push).toBe(true);
      const sends = await tx`select source, recipients, push_queued, partner_id from app.notification_sends where id in ${tx([...new Set(rows.map((x) => x.send_id as string))])}`;
      expect(sends).toHaveLength(2);
      expect(sends.every((x) => x.source === "offline" && x.partner_id === w.partner)).toBe(true);
      // never paused, and never counted in the weekly cap
      await tx`update app.platform_push_settings set paused_all = true`;
      expect((await tx`select app_private.push_paused('offline') as p`)[0]!.p).toBe(false);
      expect((await tx`select app_private.send_is_paused(${rows[0]!.send_id}) as p`)[0]!.p).toBe(false);
      // a replay of the same batch answers the same and sends nothing more
      expect(await syncOfflineUses(deps, w.device, sent)).toMatchObject({ success: true, data: { refused: 3 } });
      expect((await tx`select count(*)::int as n from app.notifications where kind = 'offline_invalidated' and account_id in ${tx(all)}`)[0]!.n).toBe(rows.length);
    }));
});

describe("flag and receipts", () => {
  it("only the super admin changes the flag, and it is audited", () =>
    withRollback(async (tx) => {
      const [sa, owner] = users as [string, string];
      await createAccount(tx, sa);
      await createAccount(tx, owner);
      await assignRole(tx, sa, "super_admin");
      const w = await world(tx, { enabled: false });
      await assignRole(tx, owner, "partner_owner", { partnerId: w.partner });
      await expectPgError(asUser(tx, owner, (sp) => sp`select app.set_partner_offline_counter(${w.partner}::uuid, true)`), PERMISSION_DENIED);
      await expectPgError(asUser(tx, owner, (sp) => sp`update app.partners set offline_counter_enabled = true where id = ${w.partner}`), PERMISSION_DENIED);
      await asUser(tx, sa, (sp) => sp`select app.set_partner_offline_counter(${w.partner}::uuid, true)`);
      expect((await tx`select offline_counter_enabled as e from app.partners where id = ${w.partner}`)[0]!.e).toBe(true);
      expect((await tx`select count(*)::int as n from app.audit_logs where action = 'partner.offline_counter_changed' and partner_id = ${w.partner}`)[0]!.n).toBe(1);
    }));

  it("sessions cannot read the receipts", () =>
    withRollback(async (tx) => {
      const [owner] = users as [string];
      await createAccount(tx, owner);
      const w = await world(tx);
      await assignRole(tx, owner, "partner_owner", { partnerId: w.partner });
      await expectPgError(asUser(tx, owner, (sp) => sp`select * from app.offline_sync_receipts`), PERMISSION_DENIED);
    }));
});

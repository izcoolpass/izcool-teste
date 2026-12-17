import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { attendantByPinSql, attendantSql } from "@/modules/counter/infrastructure/counter-sql";
import { deviceByTokenDigestSql, enrollSql, linkByCodeSql } from "@/modules/counter/infrastructure/link-sql";
import type { LinkContext } from "@/modules/counter/application/ports";
import { createLinkSql, revokeDeviceSql, rotateLinkSql, storeDevicesSql, activeLinkSql } from "@/modules/partners/infrastructure/counter-link-sql";
import { testUserIds } from "../support/auth-users";
import { executorFor } from "../support/counter";
import { asUser, attempt, CHECK_VIOLATION, expectPgError, FK_VIOLATION, PERMISSION_DENIED, sql, UNIQUE_VIOLATION, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createPartner, createStaff, hex64 } from "../support/fixtures";

/** D139/D159 — the counter link and released devices (migrations 20261128000100, 20261211000100). Every test rolls back. Store-code specifics: counter-store-code.test.ts. */
let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(() => sql.end({ timeout: 2 }));

const CODE_A = "k7m29qxa4b";
const CODE_B = "p3d8hn5ws6";

async function world(tx: Tx) {
  const [ownerA, ownerB] = users as [string, string];
  for (const u of [ownerA, ownerB]) await createAccount(tx, u);
  const partnerA = await createPartner(tx);
  const partnerB = await createPartner(tx);
  await assignRole(tx, ownerA, "partner_owner", { partnerId: partnerA });
  await assignRole(tx, ownerB, "partner_owner", { partnerId: partnerB });
  const ana = await createStaff(tx, partnerA);
  const bia = await createStaff(tx, partnerA);
  const carla = await createStaff(tx, partnerB);
  const system = executorFor(tx);
  const as = <T>(account: string, work: Parameters<typeof asUser<T>>[2]) => asUser(tx, account, work);
  /** The owner's own session, as the app runs the owner writes. */
  const asOwner = <T>(account: string, work: (exec: ReturnType<typeof executorFor>) => Promise<T>) => asUser(tx, account, (sp) => work(executorFor(sp)));
  const linkA = await asOwner(ownerA, (e) => createLinkSql(e, partnerA, ownerA, CODE_A));
  if (linkA === "exists") throw new Error("unexpected");
  const context: LinkContext = { linkId: linkA.id, partnerId: partnerA, storeName: "Loja A", code: CODE_A, timeZone: "America/Sao_Paulo" };
  return { tx, ownerA, ownerB, partnerA, partnerB, ana, bia, carla, system, as, asOwner, linkA: linkA.id, context };
}

/** D159 — releases a device FOR THE STORE with its activation code, the way the privileged path does (`_staffId` kept for readability of the old tests). */
async function release(w: Awaited<ReturnType<typeof world>>, _staffId?: string, token = hex64(), deviceId: string | null = null) {
  const [row] = await w.tx`select code_digest from app.counter_store_codes where partner_id = ${w.partnerA}`;
  let digest = row?.code_digest as string | undefined;
  if (!digest) {
    digest = hex64();
    await w.tx`insert into app.counter_store_codes (partner_id, code_digest) values (${w.partnerA}, ${digest})`;
  }
  const outcome = await enrollSql(w.system, { link: w.context, digest, deviceId, newTokenDigest: token, label: "Chrome · Android", requestIp: null });
  if (outcome === "gone" || outcome === "wrong_code") throw new Error(outcome);
  return { deviceId: outcome.deviceId, created: outcome.created, token };
}

/** Partner status moves only through the guarded path: the tests open it the way the counter tests do. */
const setPartnerStatus = async (tx: Tx, partner: string, status: "active" | "paused") => {
  await tx`select set_config('app.partner_status_change', 'allowed', true)`;
  await tx`update app.partners set status = ${status}::app.partner_status where id = ${partner}`;
};

const setCode = async (tx: Tx, staffId: string, digest: string) => {
  await tx`update app.partner_staff set access_code_digest = ${digest}, access_code_set_at = now() where id = ${staffId}`;
};

describe("tenant isolation of links, devices and enrolments (RLS)", () => {
  it("the owner of store B cannot read or revoke anything of store A, and cannot open a link for it", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const { deviceId } = await release(w, w.ana);
      expect(await w.asOwner(w.ownerA, (e) => activeLinkSql(e, w.partnerA))).toMatchObject({ code: CODE_A });
      expect((await w.as(w.ownerA, (s) => s`select id, store_enrolled_at is not null as enrolled from app.counter_devices`))).toEqual([{ id: deviceId, enrolled: true }]);

      expect(await w.asOwner(w.ownerB, (e) => activeLinkSql(e, w.partnerA))).toBeNull();
      expect(await w.asOwner(w.ownerB, (e) => storeDevicesSql(e, w.partnerA))).toEqual([]);
      expect(await w.as(w.ownerB, (s) => s`select id from app.counter_devices`)).toHaveLength(0);
      // RLS filters the rows: the updates touch nothing, they do not fail.
      expect(await w.as(w.ownerB, (s) => s`update app.counter_links set revoked_at = now() where id = ${w.linkA} returning id`)).toHaveLength(0);
      expect(await w.as(w.ownerB, (s) => s`update app.counter_devices set revoked_at = now() where id = ${deviceId} returning id`)).toHaveLength(0);
      expect(await w.asOwner(w.ownerB, (e) => revokeDeviceSql(e, w.partnerA, deviceId))).toBe("not_found");
      await expectPgError(attempt(tx, () => w.as(w.ownerB, (s) => s`insert into app.counter_links (partner_id, code, created_by) values (${w.partnerA}, ${CODE_B}, ${w.ownerB})`)), PERMISSION_DENIED);
      const [still] = await tx`select count(*)::int as n from app.counter_devices where revoked_at is null and partner_id = ${w.partnerA}`;
      expect(still?.n).toBe(1);
    }));

  it("a session never reads a digest: not the personal code's, not the device token's", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await release(w, w.ana);
      await expectPgError(attempt(tx, () => w.as(w.ownerA, (s) => s`select access_code_digest from app.partner_staff`)), PERMISSION_DENIED);
      await expectPgError(attempt(tx, () => w.as(w.ownerA, (s) => s`select token_digest from app.counter_devices`)), PERMISSION_DENIED);
      const rows = await w.as(w.ownerA, (s) => s`select id, access_code_set_at from app.partner_staff where partner_id = ${w.partnerA}`);
      expect(rows).toHaveLength(2);
    }));

  it("the owner can only switch things off: a revoked row never comes back, and nothing else is writable", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const { deviceId } = await release(w, w.ana);
      expect(await w.as(w.ownerA, (s) => s`update app.counter_devices set revoked_at = now() where id = ${deviceId} returning id`)).toHaveLength(1);
      expect(await w.as(w.ownerA, (s) => s`update app.counter_devices set revoked_at = null where id = ${deviceId} returning id`)).toHaveLength(0);
      await expectPgError(attempt(tx, () => w.as(w.ownerA, (s) => s`update app.counter_devices set store_enrolled_at = now() where id = ${deviceId}`)), PERMISSION_DENIED);
      await expectPgError(attempt(tx, () => w.as(w.ownerA, (s) => s`update app.counter_devices set token_digest = ${hex64()} where id = ${deviceId}`)), PERMISSION_DENIED);
      await expectPgError(attempt(tx, () => w.as(w.ownerA, (s) => s`update app.counter_links set code = ${CODE_B} where id = ${w.linkA}`)), PERMISSION_DENIED);
      await expectPgError(attempt(tx, () => w.as(w.ownerA, (s) => s`insert into app.counter_devices (partner_id, link_id, token_digest) values (${w.partnerA}, ${w.linkA}, ${hex64()})`)), PERMISSION_DENIED);
    }));
});

describe("constraints", () => {
  it("one ACTIVE link per store; the code shape and uniqueness are held by the database", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      expect(await w.asOwner(w.ownerA, (e) => createLinkSql(e, w.partnerA, w.ownerA, CODE_B))).toBe("exists");
      await expectPgError(attempt(tx, (sp) => sp`insert into app.counter_links (partner_id, code) values (${w.partnerA}, ${"p3d8hn5ws7"})`), UNIQUE_VIOLATION, /counter_links_active_key/);
      for (const bad of ["K7M29QXA4B", "k7m29qxa4", "k7m29qxa40", "k7m29qxal4", "k7m29qxa4bc"]) {
        await expectPgError(attempt(tx, (sp) => sp`insert into app.counter_links (partner_id, code) values (${w.partnerB}, ${bad})`), CHECK_VIOLATION);
      }
      await expectPgError(attempt(tx, (sp) => sp`insert into app.counter_links (partner_id, code) values (${w.partnerB}, ${CODE_A})`), UNIQUE_VIOLATION, /counter_links_code_key/);
    }));

  it("an attendant of another store cannot be enrolled on a device (composite FK), and a code digest is unique per store", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const { deviceId } = await release(w, w.ana);
      await expectPgError(attempt(tx, (sp) => sp`insert into app.counter_device_staff (device_id, staff_id, partner_id) values (${deviceId}, ${w.carla}, ${w.partnerA})`), FK_VIOLATION);
      const digest = hex64();
      await setCode(tx, w.ana, digest);
      await expectPgError(attempt(tx, (sp) => setCode(sp, w.bia, digest)), UNIQUE_VIOLATION, /partner_staff_access_code_key/);
      await setCode(tx, w.carla, digest); // the same digest in ANOTHER store is not a collision
      await expectPgError(attempt(tx, (sp) => sp`update app.partner_staff set access_code_digest = 'not-hex', access_code_set_at = now() where id = ${w.bia}`), CHECK_VIOLATION);
      await expectPgError(attempt(tx, (sp) => sp`update app.partner_staff set access_code_digest = ${hex64()} where id = ${w.bia}`), CHECK_VIOLATION);
    }));
});

describe("the PIN and the live shift on a device", () => {
  const PIN = hex64();

  it("D159: on a device released for the store, ANY active attendant of the store opens a shift with their PIN", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await tx`update app.partner_staff set pin_digest = ${PIN} where id = ${w.ana}`;
      const device = await release(w);
      expect(await attendantByPinSql(w.system, w.partnerA, PIN, device.deviceId)).toMatchObject({ id: w.ana });
      expect(await attendantByPinSql(w.system, w.partnerA, PIN, null)).toMatchObject({ id: w.ana });
      // Another store's attendant (Carla) never opens a shift here, whatever her PIN.
      await tx`update app.partner_staff set pin_digest = ${PIN} where id = ${w.carla}`;
      expect(await attendantByPinSql(w.system, w.partnerB, PIN, device.deviceId)).toBeNull();
      // A device of the old per-attendant release (no store enrolment) opens nothing.
      await tx`update app.counter_devices set store_enrolled_at = null where id = ${device.deviceId}`;
      expect(await attendantByPinSql(w.system, w.partnerA, PIN, device.deviceId)).toBeNull();
    }));

  it("every action re-checks device, enrolment, attendant and store; the owner's own counter is unaffected", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const { deviceId } = await release(w, w.ana);
      expect(await attendantSql(w.system, w.partnerA, w.ana, deviceId)).toMatchObject({ id: w.ana });
      expect(await attendantSql(w.system, w.partnerA, w.bia, deviceId)).toMatchObject({ id: w.bia }); // D159: the device is the store's
      expect(await attendantSql(w.system, w.partnerA, w.ana, null)).toMatchObject({ id: w.ana });
      await tx`update app.partner_staff set status = 'suspended' where id = ${w.ana}`;
      expect(await attendantSql(w.system, w.partnerA, w.ana, deviceId)).toBeNull();
      expect(await attendantSql(w.system, w.partnerA, w.ana, null)).toBeNull();
      await tx`update app.partner_staff set status = 'active' where id = ${w.ana}`;
      await setPartnerStatus(tx, w.partnerA, "paused");
      expect(await attendantSql(w.system, w.partnerA, w.ana, deviceId)).toBeNull();
    }));

  it("a device expires 30 days after its last use, and each use pushes it forward (at most once an hour)", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const { deviceId, token } = await release(w, w.ana);
      await tx`update app.counter_devices set last_used_at = now() - interval '29 days' where id = ${deviceId}`;
      expect(await deviceByTokenDigestSql(w.system, w.linkA, token)).toEqual({ id: deviceId, status: "enrolled" });
      expect(await attendantSql(w.system, w.partnerA, w.ana, deviceId)).toMatchObject({ id: w.ana });
      const [bumped] = await tx`select last_used_at > now() - interval '1 minute' as fresh from app.counter_devices where id = ${deviceId}`;
      expect(bumped?.fresh).toBe(true);
      await tx`update app.counter_devices set last_used_at = now() - interval '31 days' where id = ${deviceId}`;
      expect(await deviceByTokenDigestSql(w.system, w.linkA, token)).toEqual({ id: deviceId, status: "expired" });
      expect(await attendantSql(w.system, w.partnerA, w.ana, deviceId)).toBeNull();
    }));

  it("the token belongs to ONE link: the same digest looked up under another link finds nothing", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const { token } = await release(w, w.ana);
      expect(await deviceByTokenDigestSql(w.system, w.linkA, token)).toMatchObject({ status: "enrolled" });
      expect(await deviceByTokenDigestSql(w.system, "00000000-0000-4000-8000-000000000000", token)).toBeNull();
      expect(await deviceByTokenDigestSql(w.system, w.linkA, hex64())).toBeNull();
    }));
});

describe("what the owner can switch off", () => {
  it("rotating the link stops the old code, switches every device off and opens the new link in one step", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const { deviceId, token } = await release(w, w.ana);
      const rotated = await w.asOwner(w.ownerA, (e) => rotateLinkSql(e, w.partnerA, w.ownerA, CODE_B));
      expect(rotated).not.toBe("no_link");
      expect(await linkByCodeSql(w.system, CODE_A)).toBeNull();
      expect(await linkByCodeSql(w.system, CODE_B)).toMatchObject({ active: true, link: { partnerId: w.partnerA } });
      // The cookie path is the old link's: its token now finds a revoked device (the old link itself no longer opens).
      expect(await deviceByTokenDigestSql(w.system, w.linkA, token)).toEqual({ id: deviceId, status: "revoked" });
      expect(await attendantSql(w.system, w.partnerA, w.ana, deviceId)).toBeNull();
      expect(await w.asOwner(w.ownerA, (e) => storeDevicesSql(e, w.partnerA))).toEqual([]);
      const [active] = await tx`select count(*)::int as n from app.counter_links where partner_id = ${w.partnerA} and revoked_at is null`;
      expect(active?.n).toBe(1);
      const audit = await tx`select action, after::text as after from app.audit_logs where partner_id = ${w.partnerA} and action = 'counter_link.rotated'`;
      expect(audit).toHaveLength(1);
      expect(String(audit[0]?.after)).toContain('"devices_revoked": 1');
      // The other store has no link to rotate; rotating twice on a revoked state is impossible.
      expect(await w.asOwner(w.ownerB, (e) => rotateLinkSql(e, w.partnerB, w.ownerB, "q4t7xk2m9c"))).toBe("no_link");
    }));

  it("D159: the owner sees the store's released devices and disconnects one, with its audit row", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const { deviceId, token } = await release(w);
      expect(await w.asOwner(w.ownerA, (e) => storeDevicesSql(e, w.partnerA))).toMatchObject([{ deviceId, label: "Chrome · Android" }]);
      expect(await w.asOwner(w.ownerA, (e) => revokeDeviceSql(e, w.partnerA, deviceId))).toBe("ok");
      expect(await deviceByTokenDigestSql(w.system, w.linkA, token)).toEqual({ id: deviceId, status: "revoked" });
      expect(await w.asOwner(w.ownerA, (e) => storeDevicesSql(e, w.partnerA))).toEqual([]);
      expect(await w.asOwner(w.ownerA, (e) => revokeDeviceSql(e, w.partnerA, deviceId))).toBe("not_found");
      const audit = await tx`select action from app.audit_logs where partner_id = ${w.partnerA} and action = 'counter_device.revoked'`;
      expect(audit).toHaveLength(1);
    }));
});

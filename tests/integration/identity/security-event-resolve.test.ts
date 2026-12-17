import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDatabase } from "@/shared/infrastructure/db/connection";
import { testUserIds } from "../support/auth-users";
import { asUser, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createSchool } from "../support/fixtures";

let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(async () => {
  await closeDatabase();
  await sql.end({ timeout: 2 });
});

async function world(tx: Tx) {
  const [admin, staff] = users as [string, string];
  await createAccount(tx, admin);
  await createAccount(tx, staff);
  await assignRole(tx, admin, "super_admin");
  const schoolId = await createSchool(tx);
  await assignRole(tx, staff, "school_staff", { schoolId });
  const [event] = await tx<{ id: string }[]>`
    insert into app.security_events (kind, severity, fingerprint, message)
    values ('zz.resolve_test', 'critical', 'abcdef0123456789abcdef0123456789', 'evento de teste') returning id`;
  return { admin, staff, eventId: event!.id };
}

describe("verifying security events (D118)", () => {
  it("the super admin marks an open event as checked, with the author, and an audit row carries the reason", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const rows = await asUser(tx, w.admin, (sp) => sp<{ id: string }[]>`update app.security_events set resolved_at = now(), resolved_by = ${w.admin}::uuid where id = ${w.eventId}::uuid and resolved_at is null returning id`);
      expect(rows).toHaveLength(1);
      const [e] = await tx`select resolved_by, resolved_at is not null as done from app.security_events where id = ${w.eventId}`;
      expect(e).toMatchObject({ resolved_by: w.admin, done: true });
      await asUser(tx, w.admin, (sp) => sp`select app.write_audit('security_event.resolved', 'security_event', ${w.eventId}::uuid, null, null, null, '{"severity_scope":"one"}'::jsonb, 'Conferido pela equipe.')`);
      const [audit] = await tx`select justification from app.audit_logs where action = 'security_event.resolved' and entity_id = ${w.eventId}`;
      expect(audit?.justification).toBe("Conferido pela equipe.");
    }));

  it("nobody else can verify: the staff of a school neither sees nor updates the event", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const rows = await asUser(tx, w.staff, (sp) => sp`update app.security_events set resolved_at = now(), resolved_by = ${w.staff}::uuid where id = ${w.eventId}::uuid returning id`);
      expect(rows).toHaveLength(0);
      const [e] = await tx`select resolved_at is null as open from app.security_events where id = ${w.eventId}`;
      expect(e?.open).toBe(true);
    }));

  it("a new occurrence after the check opens a new event: the dedupe only merges into open ones", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await tx`update app.security_events set resolved_at = now(), resolved_by = ${w.admin}::uuid where id = ${w.eventId}`;
      const [again] = await tx<{ id: string }[]>`
        select app_private.log_security_event('zz.resolve_test', 'critical'::app.security_severity, null::smallint, 'abcdef0123456789abcdef0123456789', null::uuid, null::uuid, null::uuid, null::inet, null, null, null, 'evento de teste', null, '{}'::jsonb) as id`;
      expect(again?.id).not.toBe(w.eventId);
      const [open] = await tx`select count(*)::int as n from app.security_events where fingerprint = 'abcdef0123456789abcdef0123456789' and resolved_at is null`;
      expect(open?.n).toBe(1);
    }));
});

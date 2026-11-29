import "server-only";
import { sql } from "drizzle-orm";
import { executorOf, type SqlExecutor } from "@/shared/infrastructure/db/executor";
import { withSystemTransaction } from "@/shared/infrastructure/db/privileged";
import type { TenancyStore } from "../application/ports";
import type { InviteStatus } from "../application/read-models";
import { requeueInvitedSql, schoolScope } from "./invite-scope-sql";
import { findInvitedCoordinator, insertSchoolWithCoordinator, replaceCoordinatorEmailSql } from "./school-sql";

const TAKEN_SLUG = ["Este identificador já é usado por outra escola."];
const TAKEN_PREFIX = ["Este prefixo já é usado por outra escola."];

/** Postgres unique violation on a known constraint → the form field it belongs to. */
export function conflictFromError(error: unknown): Record<string, string[]> | null {
  // Drizzle wraps driver errors (DrizzleQueryError); the Postgres error is the cause.
  const e = ((error as { cause?: unknown })?.cause ?? error) as { code?: string; constraint_name?: string };
  if (e.code !== "23505") return null;
  if (e.constraint_name?.includes("slug")) return { slug: TAKEN_SLUG };
  if (e.constraint_name?.includes("member_code_prefix")) return { memberCodePrefix: TAKEN_PREFIX };
  return null;
}

/** Retires older pending invites for the account, then queues a fresh one; audit `school.invite_resend`. */
export const requeueInviteSql = (tx: SqlExecutor, schoolId: string, accountId: string) => requeueInvitedSql(tx, schoolScope(schoolId), accountId);

/**
 * School onboarding writes the coordinator's account row (no session may create accounts), so it
 * runs on the privileged connection. Authorization happened in the use case; the actor is recorded
 * as the audit author.
 */
export const privilegedSchoolStore: Pick<TenancyStore, "findConflicts" | "accountByEmail" | "createSchool" | "requeueInvite" | "invitedCoordinator" | "replaceCoordinatorEmail"> = {
  async findConflicts({ slug, memberCodePrefix, planId, networkId }) {
    const [row] = await withSystemTransaction({ actorAccountId: null, purpose: "school: pre-check" }, (tx) =>
      tx.execute<{ slug_taken: boolean; prefix_taken: boolean; plan_ok: boolean; network_ok: boolean }>(sql`
        select exists (select 1 from app.schools where slug = ${slug}) as slug_taken,
               exists (select 1 from app.schools where member_code_prefix = ${memberCodePrefix}) as prefix_taken,
               exists (select 1 from app.plans where id = ${planId}) as plan_ok,
               (${networkId}::uuid is null or exists (select 1 from app.networks where id = ${networkId}::uuid and status = 'active')) as network_ok`),
    );
    const fields: Record<string, string[]> = {};
    if (row?.slug_taken) fields.slug = TAKEN_SLUG;
    if (row?.prefix_taken) fields.memberCodePrefix = TAKEN_PREFIX;
    if (!row?.plan_ok) fields.planId = ["Escolha um plano da lista."];
    if (!row?.network_ok) fields.networkId = ["Escolha uma rede ativa da lista."];
    return fields;
  },

  async accountByEmail(email) {
    const [row] = await withSystemTransaction({ actorAccountId: null, purpose: "school: coordinator lookup" }, (tx) =>
      tx.execute<{ id: string; status: "invited" | "active" | "suspended" }>(sql`select id, status from app.accounts where email_canonical = app_private.canonical_email(${email}::text)`),
    );
    return row ?? null;
  },

  async createSchool(input, coordinator, actor) {
    try {
      return await withSystemTransaction(
        { actorAccountId: actor.accountId, requestIp: actor.requestIp ?? undefined, purpose: "school: create with coordinator" },
        (tx) => insertSchoolWithCoordinator(executorOf(tx), input, coordinator, actor.accountId),
      );
    } catch (error) {
      const conflicts = conflictFromError(error);
      if (conflicts) return { conflicts };
      throw error;
    }
  },

  async requeueInvite(schoolId, accountId, actor) {
    return withSystemTransaction({ actorAccountId: actor.accountId, requestIp: actor.requestIp ?? undefined, purpose: "school: resend coordinator invite" }, (tx) =>
      requeueInviteSql(executorOf(tx), schoolId, accountId),
    );
  },

  async invitedCoordinator(schoolId, accountId) {
    const target = await withSystemTransaction({ actorAccountId: null, purpose: "school: coordinator email pre-check" }, (tx) =>
      findInvitedCoordinator(executorOf(tx), schoolId, accountId),
    );
    if (!target) return "not_invited";
    return target.otherRoles > 0 ? "shared" : { email: target.email };
  },

  async replaceCoordinatorEmail(schoolId, accountId, email, actor) {
    try {
      return await withSystemTransaction({ actorAccountId: actor.accountId, requestIp: actor.requestIp ?? undefined, purpose: "school: correct coordinator email" }, (tx) =>
        replaceCoordinatorEmailSql(executorOf(tx), schoolId, accountId, email),
      );
    } catch (error) {
      const e = ((error as { cause?: unknown })?.cause ?? error) as { code?: string };
      if (e.code === "23505") return "taken";
      throw error;
    }
  },
};

/**
 * Latest invite delivery per coordinator (the outbox is not readable by any session). Read-only;
 * callers must already have authorized the viewer for this school (super admin detail page).
 */
export async function inviteStatuses(accountIds: readonly string[]): Promise<InviteStatus[]> {
  if (accountIds.length === 0) return [];
  const rows = await withSystemTransaction({ actorAccountId: null, purpose: "school: invite delivery status" }, (tx) =>
    tx.execute<{ account_id: string; status: InviteStatus["status"]; last_error: string | null; created_at: string }>(sql`
      select distinct on (payload->>'account_id') payload->>'account_id' as account_id, status, last_error, created_at::text as created_at
        from app.outbox
       where topic = 'auth.invite' and payload->>'account_id' in (${sql.join(accountIds.map((id) => sql`${id}`), sql`, `)})
       order by payload->>'account_id', id desc`),
  );
  return rows.map((r) => ({ accountId: r.account_id, status: r.status, lastError: r.last_error, createdAt: r.created_at }));
}

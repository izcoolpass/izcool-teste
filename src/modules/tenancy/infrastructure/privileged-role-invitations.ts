import "server-only";
import { sql } from "drizzle-orm";
import { executorOf } from "@/shared/infrastructure/db/executor";
import { withSystemTransaction } from "@/shared/infrastructure/db/privileged";
import type { MyRoleInvitation, RoleInvitationStore } from "../application/role-invitation-ports";
import { acceptRoleInvitationSql, declineRoleInvitationSql, invitationFacts, resendRoleInvitationSql, revokeInviteSql } from "./role-invitation-sql";

/** D175 — every write runs as a system transaction; the use case authorized it, the audit author is the actor (jwt sub). */
export const privilegedRoleInvitationStore: RoleInvitationStore = {
  accept: (invitationId, actor) =>
    withSystemTransaction({ actorAccountId: actor.accountId, requestIp: actor.requestIp ?? undefined, purpose: "role invitation: accept" }, async (tx) => {
      const e = executorOf(tx);
      const outcome = await acceptRoleInvitationSql(e, invitationId, actor.accountId);
      if (outcome !== "ok") return outcome;
      const facts = await invitationFacts(e, invitationId);
      return { role: facts.role, scopeName: facts.scope_name };
    }),

  decline: (invitationId, actor) =>
    withSystemTransaction({ actorAccountId: actor.accountId, requestIp: actor.requestIp ?? undefined, purpose: "role invitation: decline" }, (tx) =>
      declineRoleInvitationSql(executorOf(tx), invitationId, actor.accountId),
    ),

  resend: (invitationId, actor) =>
    withSystemTransaction({ actorAccountId: actor.accountId, requestIp: actor.requestIp ?? undefined, purpose: "role invitation: resend" }, (tx) => resendRoleInvitationSql(executorOf(tx), invitationId)),

  revoke: (scope, scopeId, accountId, actor) =>
    withSystemTransaction({ actorAccountId: actor.accountId, requestIp: actor.requestIp ?? undefined, purpose: "role invitation: revoke" }, (tx) => revokeInviteSql(executorOf(tx), scope, scopeId, accountId)),
};

/**
 * The viewer's own open invitations. The invited person holds no role yet, so RLS hides the scope's
 * name from their session: names are read here, but only for rows of this account.
 */
export async function ownRoleInvitations(accountId: string): Promise<MyRoleInvitation[]> {
  const rows = await withSystemTransaction({ actorAccountId: null, purpose: "role invitation: own list" }, (tx) =>
    tx.execute<{ id: string; role: MyRoleInvitation["role"]; scope_name: string; kind: MyRoleInvitation["clientKind"]; expires_at: string }>(sql`
      select i.id, i.role::text as role, coalesce(n.name, s.name, p.trade_name) as scope_name, s.kind::text as kind, (to_json(i.expires_at) #>> '{}') as expires_at
        from app.role_invitations i
        left join app.networks n on n.id = i.network_id
        left join app.schools s on s.id = i.school_id
        left join app.partners p on p.id = i.partner_id
       where i.account_id = ${accountId}::uuid and i.status = 'pending' and i.expires_at > now()
       order by i.created_at, i.id`),
  );
  return rows.map((r) => ({ id: r.id, role: r.role, scopeName: r.scope_name, clientKind: r.kind, expiresAt: new Date(r.expires_at).toISOString() }));
}

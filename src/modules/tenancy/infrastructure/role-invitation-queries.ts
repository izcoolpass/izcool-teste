import "server-only";
import { sql } from "drizzle-orm";
import { withUserTransaction, type SessionIdentity } from "@/shared/infrastructure/db/session";
import type { MyRoleInvitation, PendingRoleInvitation } from "../application/role-invitation-ports";
import { ROLE_OF_SCOPE, type InvitationScope } from "../domain/role-invitation";
import { ownRoleInvitations } from "./privileged-role-invitations";
import { ROLE_SCOPE } from "./role-grant-sql";

/** D175 — the viewer's own pending, non-expired invitations, with the scope's name. */
export const myRoleInvitations = (viewer: { accountId: string }): Promise<MyRoleInvitation[]> => ownRoleInvitations(viewer.accountId);

/** D175 — pending invitations of one scope for the super admin's page, expired ones included. Runs as the viewer's session (RLS). */
export async function pendingRoleInvitations(viewer: SessionIdentity, scope: InvitationScope, scopeId: string): Promise<PendingRoleInvitation[]> {
  return withUserTransaction(viewer, async (tx) => {
    const rows = await tx.execute<{ id: string; account_id: string; full_name: string; email: string; expires_at: string; expired: boolean }>(sql`
      select i.id, i.account_id, a.full_name, a.email::text as email, (to_json(i.expires_at) #>> '{}') as expires_at, i.expires_at <= now() as expired
        from app.role_invitations i join app.accounts a on a.id = i.account_id
       where i.status = 'pending' and i.role = ${ROLE_OF_SCOPE[scope]}::app.app_role and i.${ROLE_SCOPE[scope].column} = ${scopeId}::uuid
       order by i.created_at, i.id`);
    return rows.map((r) => ({ id: r.id, accountId: r.account_id, fullName: r.full_name, email: r.email, expiresAt: new Date(r.expires_at).toISOString(), expired: r.expired }));
  });
}

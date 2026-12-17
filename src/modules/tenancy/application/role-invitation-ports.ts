import type { RateLimiter, SecurityEventSink } from "@/modules/security";
import type { ClientKind } from "@/shared/domain/client-terms";
import type { InvitationRole, InvitationScope } from "../domain/role-invitation";
import type { OutboxKick, TenancyActor } from "./ports";

export interface MyRoleInvitation {
  id: string;
  role: InvitationRole;
  scopeName: string;
  clientKind: ClientKind | null;
  /** ISO 8601. */
  expiresAt: string;
}

export interface PendingRoleInvitation {
  id: string;
  accountId: string;
  fullName: string;
  email: string;
  /** ISO 8601. */
  expiresAt: string;
  expired: boolean;
}

/** The invited person: their own session account and the request address. */
export interface InvitationActor {
  accountId: string;
  requestIp: string | null;
}

export interface RoleInvitationStore {
  /** ONE transaction: the role is granted, the invitation closed, `*_accept` audited. */
  accept(invitationId: string, actor: InvitationActor): Promise<{ role: InvitationRole; scopeName: string } | "not_found" | "expired">;
  decline(invitationId: string, actor: InvitationActor): Promise<"ok" | "not_found">;
  resend(invitationId: string, actor: TenancyActor): Promise<"queued" | "not_pending">;
  revoke(scope: InvitationScope, scopeId: string, accountId: string, actor: TenancyActor): Promise<"ok" | "not_pending">;
}

export interface RoleInvitationDeps {
  store: RoleInvitationStore;
  limiter: RateLimiter;
  events: SecurityEventSink;
  outbox: OutboxKick;
}

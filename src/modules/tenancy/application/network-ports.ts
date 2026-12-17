import type { ManagerScope } from "../domain/manager";
import type { CreateNetworkInput } from "../domain/network";
import type { AuthUsers, CoordinatorAccount, OutboxKick, TenancyActor } from "./ports";

export type AdminAccount = { accountId: string; isNew: boolean; needsInvite: boolean };

export interface NetworkStore {
  accountByEmail(email: string): Promise<CoordinatorAccount>;
  /** ONE transaction: network, admin account when new, `network_admin` assignment, invite, `network.create` audit. */
  createNetwork(input: CreateNetworkInput, admin: AdminAccount, actor: TenancyActor): Promise<{ networkId: string } | { conflicts: Record<string, string[]> }>;
  /** ONE transaction: assignment (re-activated when revoked before), account when new, invite, `network.admin_add` audit. D175: an existing ACTIVE account gets a role invitation instead of the assignment. */
  addAdmin(networkId: string, input: { adminName: string; adminEmail: string }, admin: AdminAccount, actor: TenancyActor): Promise<"ok" | "not_found" | "already_admin" | "already_invited">;
  /** D165. ONE transaction, like `addAdmin`, for an institution's coordination or a store's owner. */
  addManager(scope: ManagerScope, scopeId: string, who: { name: string; email: string }, admin: AdminAccount, actor: TenancyActor): Promise<"ok" | "not_found" | "already_admin" | "already_invited">;
  /** ONE transaction: refuses the last active administrator; `network.admin_remove` audit with the reason. */
  removeAdmin(networkId: string, accountId: string, reason: string, actor: TenancyActor): Promise<"ok" | "not_admin" | "last_admin">;
  renameNetwork(networkId: string, name: string, reason: string, actor: TenancyActor): Promise<"ok" | "not_found" | "unchanged">;
  requeueInvite(networkId: string, accountId: string, actor: TenancyActor): Promise<"queued" | "not_invited">;
  invitedAdmin(networkId: string, accountId: string): Promise<{ email: string } | "not_invited" | "shared">;
  replaceAdminEmail(networkId: string, accountId: string, email: string, actor: TenancyActor): Promise<"ok" | "not_invited" | "taken">;
}

export interface NetworkDeps {
  store: NetworkStore;
  authUsers: AuthUsers;
  outbox: OutboxKick;
  /** D121: demo mode only accepts @demo.izcool.com.br addresses. */
  demo?: boolean;
}

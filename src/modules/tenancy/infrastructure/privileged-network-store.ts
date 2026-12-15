import "server-only";
import { executorOf } from "@/shared/infrastructure/db/executor";
import { withSystemTransaction } from "@/shared/infrastructure/db/privileged";
import type { NetworkStore } from "../application/network-ports";
import type { TenancyActor } from "../application/ports";
import { addManagerSql } from "./manager-sql";
import { findInvitedAdmin, networkScope, replaceInvitedEmailSql, requeueInvitedSql } from "./invite-scope-sql";
import { addNetworkAdminSql, insertNetworkWithAdmin, removeNetworkAdminSql, renameNetworkSql } from "./network-admin-sql";
import { privilegedSchoolStore } from "./privileged-school-store";

const TAKEN_SLUG = ["Este identificador já é usado por outra rede."];

const write = (actor: TenancyActor, purpose: string) => ({ actorAccountId: actor.accountId, requestIp: actor.requestIp ?? undefined, purpose });
const pgCode = (error: unknown) => (((error as { cause?: unknown })?.cause ?? error) as { code?: string; constraint_name?: string });

/**
 * D146 — network and administrator writes run as system transactions (no session may create accounts),
 * each use case in ONE transaction with its audit row; the actor is recorded through the jwt sub.
 */
export const privilegedNetworkStore: NetworkStore = {
  accountByEmail: privilegedSchoolStore.accountByEmail,

  async createNetwork(input, admin, actor) {
    try {
      return await withSystemTransaction(write(actor, "network: create with administrator"), (tx) => insertNetworkWithAdmin(executorOf(tx), input, admin, actor.accountId));
    } catch (error) {
      const e = pgCode(error);
      if (e.code === "23505" && e.constraint_name?.includes("slug")) return { conflicts: { slug: TAKEN_SLUG } };
      throw error;
    }
  },

  addAdmin: (networkId, input, admin, actor) =>
    withSystemTransaction(write(actor, "network: add administrator"), (tx) => addNetworkAdminSql(executorOf(tx), networkId, input, admin, actor.accountId)),

  addManager: (scope, scopeId, who, admin, actor) =>
    withSystemTransaction(write(actor, `${scope}: add person in charge`), (tx) => addManagerSql(executorOf(tx), scope, scopeId, who, admin, actor.accountId)),

  removeAdmin: (networkId, accountId, reason, actor) =>
    withSystemTransaction(write(actor, "network: remove administrator"), (tx) => removeNetworkAdminSql(executorOf(tx), networkId, accountId, reason)),

  renameNetwork: (networkId, name, reason, actor) =>
    withSystemTransaction(write(actor, "network: rename"), (tx) => renameNetworkSql(executorOf(tx), networkId, name, reason)),

  requeueInvite: (networkId, accountId, actor) =>
    withSystemTransaction(write(actor, "network: resend administrator invite"), (tx) => requeueInvitedSql(executorOf(tx), networkScope(networkId), accountId)),

  async invitedAdmin(networkId, accountId) {
    const target = await withSystemTransaction({ actorAccountId: null, purpose: "network: administrator email pre-check" }, (tx) =>
      findInvitedAdmin(executorOf(tx), networkScope(networkId), accountId),
    );
    if (!target) return "not_invited";
    return target.otherRoles > 0 ? "shared" : { email: target.email };
  },

  async replaceAdminEmail(networkId, accountId, email, actor) {
    try {
      return await withSystemTransaction(write(actor, "network: correct administrator email"), (tx) => replaceInvitedEmailSql(executorOf(tx), networkScope(networkId), accountId, email));
    } catch (error) {
      if (pgCode(error).code === "23505") return "taken";
      throw error;
    }
  },
};

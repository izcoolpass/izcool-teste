import { z } from "zod";
import type { ClientKind } from "@/shared/domain/client-terms";

/** D175 — a person with an active account is invited to a role and accepts it at /convites; the role row is written only then. */
export const INVITATION_SCOPES = ["network", "school", "partner"] as const;
export type InvitationScope = (typeof INVITATION_SCOPES)[number];
export type InvitationRole = "network_admin" | "school_admin" | "partner_owner";

export const ROLE_OF_SCOPE: Record<InvitationScope, InvitationRole> = { network: "network_admin", school: "school_admin", partner: "partner_owner" };
export const SCOPE_OF_ROLE: Record<InvitationRole, InvitationScope> = { network_admin: "network", school_admin: "school", partner_owner: "partner" };

/** What the access lets the person do, in the words of the invited area (a company calls its school_admin "RH"). */
export function ROLE_INVITATION_LABEL(role: InvitationRole, clientKind: ClientKind | null): string {
  switch (role) {
    case "network_admin":
      return "Acompanhar as escolas e empresas da rede, com os números e os relatórios";
    case "school_admin":
      return clientKind === "company" ? "Gerir o RH da empresa: carteirinhas, equipe, pedidos e configurações" : "Coordenar a escola: carteirinhas, equipe, pedidos e configurações";
    case "partner_owner":
      return "Gerir a loja: atendentes, ofertas e histórico de descontos";
  }
}

export const invitationIdInput = z.object({ invitationId: z.uuid() });
export const revokeInviteInput = z.object({ scope: z.enum(INVITATION_SCOPES), scopeId: z.uuid(), accountId: z.uuid() });

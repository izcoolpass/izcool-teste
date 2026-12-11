import { clientTerms, type ClientKind } from "@/shared/domain/client-terms";

/**
 * D160 — the words of the dependent notices and of the institution history. Pure: no CPF, no full name of
 * the dependent, never the name of a staff person (only the role: "a coordenação", "o RH", "a plataforma").
 */

/** Who acted on a dependent, as the notices and the history name them. */
export type DependentActorRole = "holder" | "institution" | "platform" | "system";

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const date = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

/** "a coordenação" / "o RH" / "a plataforma", with the article. */
export function actorPhrase(role: Exclude<DependentActorRole, "holder" | "system">, kind: ClientKind | null | undefined): string {
  return role === "platform" ? "a plataforma" : clientTerms(kind).theAdmin;
}

export interface Notice {
  title: string;
  body: string;
  link: string;
}

/** The holder and, for an adult with a login, the dependent: one notice each when the institution or the platform removes. */
export function removalNotices(by: "institution" | "platform", kind: ClientKind | null | undefined, dependentFirstName: string, reason: string): { holder: Notice; dependent: Notice } {
  const who = capital(actorPhrase(by, kind));
  return {
    holder: { title: "Dependente removido", body: `${who} removeu ${dependentFirstName} dos seus dependentes. Motivo: ${reason}`, link: "/carteirinha/dependentes" },
    dependent: { title: "Carteirinha de dependente encerrada", body: `${who} encerrou a sua carteirinha de dependente. Motivo: ${reason}`, link: "/carteirinha" },
  };
}

/** The holder learns the answer to a request to free a locked slot. `lockedUntil` is the end of the lock kept by a refusal. */
export function slotDecisionNotice(
  decision: "approve" | "reject", by: "institution" | "platform", kind: ClientKind | null | undefined, slotIndex: number, reason: string | null, lockedUntil: string,
): Notice {
  const who = capital(actorPhrase(by, kind));
  if (decision === "approve") {
    return { title: "Vaga liberada", body: `${who} liberou a vaga ${slotIndex} de dependente. Você já pode pedir um dependente nela.`, link: "/carteirinha/dependentes" };
  }
  return {
    title: "Pedido de vaga recusado",
    body: `${who} recusou o pedido para liberar a vaga ${slotIndex}. Motivo: ${reason ?? ""}. A vaga libera em ${date(lockedUntil)}.`,
    link: "/carteirinha/dependentes",
  };
}

// ---------------------------------------------------------------------------------------------
// Institution history
// ---------------------------------------------------------------------------------------------

export const HISTORY_EVENTS = [
  "requested", "approved", "rejected", "removed", "suspended", "reactivated", "slot_release_requested", "slot_release_approved", "slot_release_rejected",
] as const;
export type DependentHistoryEvent = (typeof HISTORY_EVENTS)[number];

export const HISTORY_EVENT_LABEL: Record<DependentHistoryEvent, string> = {
  requested: "Pedido de dependente",
  approved: "Dependente aprovado",
  rejected: "Dependente recusado",
  removed: "Dependente removido",
  suspended: "Suspenso junto com o titular",
  reactivated: "Dependente reativado",
  slot_release_requested: "Pedido para liberar vaga",
  slot_release_approved: "Vaga liberada",
  slot_release_rejected: "Liberação de vaga recusada",
};

/** The audit action (and the decision of a slot request) as a history event; null for an action the history does not show. */
export function historyEventOf(action: string, decision: string | null): DependentHistoryEvent | null {
  switch (action) {
    case "dependent.requested": return "requested";
    case "dependent.approved": return "approved";
    case "dependent.rejected": return "rejected";
    case "dependent.removed": return "removed";
    case "dependent.suspended": return "suspended";
    case "dependent.reactivated": return "reactivated";
    case "dependent_slot.requested": return "slot_release_requested";
    case "dependent_slot.decided": return decision === "approve" ? "slot_release_approved" : "slot_release_rejected";
    default: return null;
  }
}

/** The audit `by` field when written (D160 rows), else the author: the holder's own account, nobody (a system job) or the institution. */
export function historyActorOf(by: string | null, actorIsHolder: boolean, hasActor: boolean): DependentActorRole {
  if (by === "holder" || by === "platform" || by === "system") return by;
  if (by === "staff" || by === "institution") return "institution";
  if (actorIsHolder) return "holder";
  return hasActor ? "institution" : "system";
}

/** Titular · Coordenação (RH) · Plataforma · Sistema. */
export function historyActorLabel(role: DependentActorRole, kind: ClientKind | null | undefined): string {
  if (role === "holder") return "Titular";
  if (role === "platform") return "Plataforma";
  if (role === "system") return "Sistema";
  return clientTerms(kind).Admin;
}

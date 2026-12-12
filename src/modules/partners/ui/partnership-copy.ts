import { clientTerms, type ClientKind } from "@/shared/domain/client-terms";
import { formatDate } from "@/shared/ui/format";
import type { StorePartnershipNotice } from "../application/read-models";
import { PARTNERSHIP_REASON_MAX, PARTNERSHIP_REASON_MIN, type Side } from "../domain/invite";

/** D142 — the words of the pause/end dialogs, the paused/ended rows and the store's Painel banner. */

/** "os alunos e funcionários da escola" · "os colaboradores da empresa". */
function membersOf(kind: ClientKind | null): string {
  const t = clientTerms(kind);
  return t.kind === "company" ? `os ${t.employees} da ${t.org}` : `os ${t.students} e ${t.employees} da ${t.org}`;
}

export interface PartnershipDialogCopy {
  title: string;
  description: string;
  confirmLabel: string;
  reasonHelp: string;
}

/**
 * `otherName` is the other side: the store for the school, the school for the store. `kind` is the
 * school's kind (its words). Only the school ends a parceria; the store only pauses (transitionFor).
 */
export function partnershipDialogCopy(side: Side, verb: "pause" | "end", otherName: string, kind: ClientKind | null): PartnershipDialogCopy {
  const t = clientTerms(kind);
  const members = membersOf(kind);
  const other = side === "school" ? "A loja" : `A ${t.org}`;
  const reasonHelp = `De ${PARTNERSHIP_REASON_MIN} a ${PARTNERSHIP_REASON_MAX} caracteres. ${other} vê este texto no aviso.`;
  if (verb === "end") {
    return {
      title: `Encerrar a parceria com ${otherName}?`,
      description: `As ofertas da loja saem do catálogo e deixam de valer no balcão para ${members}. A loja recebe um aviso com o motivo. Para voltar, será preciso convidar a loja de novo.`,
      confirmLabel: "Encerrar parceria",
      reasonHelp,
    };
  }
  const resume = side === "school" ? "Você pode retomar a parceria quando quiser." : `Só a ${t.org} pode retomar a parceria.`;
  return {
    title: `Pausar a parceria com ${otherName}?`,
    description: `Enquanto estiver pausada, ${members} não veem as ofertas da loja e os descontos não valem no balcão. ${other} recebe um aviso com o motivo. ${resume}`,
    confirmLabel: "Pausar parceria",
    reasonHelp,
  };
}

/** The line under a paused or ended row: "Pausada desde 12/11/2026 · Motivo: …"; null for other statuses. */
export function partnershipStatusNote(status: string, since: string | null, reason: string | null): string | null {
  if (status !== "paused" && status !== "ended") return null;
  const when = since ? (status === "paused" ? ` desde ${formatDate(since)}` : ` em ${formatDate(since)}`) : "";
  const why = reason ? ` · Motivo: ${reason}` : "";
  return `${status === "paused" ? "Pausada" : "Encerrada"}${when}${why}`;
}

/** One notice of the store's Painel banner. `by === "partner"` is the store itself. */
export function partnershipNoticeLine(n: StorePartnershipNotice): { title: string; detail: string } {
  const t = clientTerms(n.clientKind);
  const verb = n.status === "paused" ? "pausou" : "encerrou";
  const title =
    n.by === "partner" ? `Você ${verb} a parceria com ${n.schoolName}`
    : n.by === "school" ? `A ${t.org} ${n.schoolName} ${verb} a parceria`
    : n.by === "platform" ? `A equipe do izcool pass ${verb} a parceria com ${n.schoolName}`
    : `A parceria com ${n.schoolName} está ${n.status === "paused" ? "pausada" : "encerrada"}`;
  const since = `${n.status === "paused" ? "Desde" : "Em"} ${formatDate(n.since)}.`;
  const why = n.reason ? ` Motivo: ${n.reason.replace(/\.+$/, "")}.` : "";
  const effect =
    n.status === "ended"
      ? ` Suas ofertas para essa ${t.org} saíram do catálogo.`
      : ` Enquanto estiver pausada, ${membersOf(n.clientKind)} não veem suas ofertas. Só a ${t.org} pode retomar.`;
  return { title, detail: `${since}${why}${effect}` };
}

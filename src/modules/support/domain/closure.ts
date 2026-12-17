import { z } from "zod";
import { stripInvisible } from "@/shared/domain/text";

/** D163 — Encerramentos: the account closure requests (D161) the super admin works on. Pure. */
export type ClosureRequestStatus = "new" | "in_contact" | "concluded" | "cancelled";
export const CLOSURE_STATUS_LABEL: Record<ClosureRequestStatus, string> = { new: "Novo", in_contact: "Em contato", concluded: "Concluído", cancelled: "Cancelado" };

/** Our own target to answer a request, in days (D163); a wait past it is marked, never blocked. */
export const CLOSURE_TARGET_DAYS = 15;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days a request waited: until it was closed, or until now while it is open. Only an open one can be late. */
export function closureWait(request: { createdAt: string; closedAt: string | null }, now: Date): { days: number; late: boolean } {
  const end = request.closedAt ? new Date(request.closedAt) : now;
  const days = Math.max(0, Math.floor((end.getTime() - new Date(request.createdAt).getTime()) / DAY_MS));
  return { days, late: request.closedAt === null && days > CLOSURE_TARGET_DAYS };
}

/** A role only this person holds, in a scope that is still running: removing it would leave nobody in charge. */
export interface SoleAdminScope {
  role: "super_admin" | "network_admin" | "school_admin" | "partner_owner";
  name: string | null;
}

const WHAT_TO_DO: Record<SoleAdminScope["role"], (name: string) => string> = {
  super_admin: () => "É o único super admin ativo. A plataforma precisa ter outro antes.",
  network_admin: (name) => `É a única pessoa ativa que administra a rede ${name}. Para concluir, a rede precisa ter outra.`,
  school_admin: (name) => `É a única pessoa ativa na coordenação ou no RH de ${name}. Adicione outra na página da instituição e espere ela ativar a conta, ou cancele a instituição quando o contrato terminar.`,
  partner_owner: (name) => `É a única pessoa ativa responsável pela loja ${name}. Adicione outra na página da loja e espere ela ativar a conta, ou bloqueie a loja quando o contrato terminar.`,
};
export const soleAdminMessage = (scope: SoleAdminScope): string => WHAT_TO_DO[scope.role](scope.name ?? "—");

const TO_THE_PERSON: Record<SoleAdminScope["role"], (name: string) => string> = {
  super_admin: () => "Você é o único super admin ativo da plataforma.",
  network_admin: (name) => `Você é a única pessoa ativa que administra a rede ${name}.`,
  school_admin: (name) => `Você é a única pessoa ativa na coordenação ou no RH de ${name}.`,
  partner_owner: (name) => `Você é a única pessoa ativa responsável pela loja ${name}.`,
};
/** D179 — the same rule, said to the person who wants to leave. */
export const soleAdminSelfMessage = (scope: SoleAdminScope): string => TO_THE_PERSON[scope.role](scope.name ?? "—");

export const closureProgressInput = z.object({
  accountId: z.uuid(),
  requestId: z.uuid(),
  status: z.enum(["new", "in_contact"], "Escolha a situação."),
  note: z.string().transform((v) => stripInvisible(v).trim()).pipe(z.string().max(2000, "Use até 2000 caracteres.")),
});

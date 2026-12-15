import { z } from "zod";
import { onlyDigits } from "@/shared/domain/cpf";
import { classifyCounterInput, type MemberCode } from "@/shared/domain/member-code";

/** D117: every support action carries the reason the super admin gives (shown in the audit trail). */
export const reasonSchema = z.string().trim().min(10, "Explique o motivo (mínimo 10 caracteres).").max(500, "O motivo pode ter no máximo 500 caracteres.");

export const adminPasswordSchema = z.string().min(1, "Informe a sua senha.").max(200);

export const newEmailSchema = z.string().trim().toLowerCase().max(254, "Informe um e-mail válido.").pipe(z.email("Informe um e-mail válido."));

export const MIN_NAME_SEARCH = 2;
const MAX_SEARCH = 120;

export type AccountQuery =
  | { kind: "email"; value: string }
  | { kind: "cpf"; digits: string }
  | { kind: "code"; code: MemberCode }
  | { kind: "name"; value: string };

/** Escapes `\`, `%` and `_` so user text is matched literally by LIKE / ILIKE. */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/**
 * What the super admin typed becomes a search. An "@" is an e-mail; eleven digits (masked or not) a
 * CPF; a member code needs a hyphen or a digit (so a name like "Ana Silva" stays a name); anything
 * else is a name. Returns null for an empty or too short input.
 */
export function classifyAccountQuery(raw: string): AccountQuery | null {
  const text = raw.trim().slice(0, MAX_SEARCH);
  if (text === "") return null;
  if (text.includes("@")) return { kind: "email", value: text.toLowerCase() };
  if (/^[\d.\-\s]+$/.test(text) && onlyDigits(text).length === 11) return { kind: "cpf", digits: onlyDigits(text) };
  if (/[\d-]/.test(text)) {
    const counter = classifyCounterInput(text);
    if (counter?.kind === "member_code") return { kind: "code", code: counter.value };
  }
  return text.length >= MIN_NAME_SEARCH ? { kind: "name", value: text } : null;
}

export const ROLE_LABEL: Record<string, string> = {
  super_admin: "Super admin",
  network_admin: "Administrador de rede",
  school_admin: "Coordenação ou RH",
  school_staff: "Secretaria ou equipe do RH",
  partner_owner: "Loja",
};

export type AccountStatus = "invited" | "active" | "suspended";
export const ACCOUNT_STATUS_LABEL: Record<AccountStatus, string> = { invited: "Convidado", active: "Ativo", suspended: "Suspenso" };

export const AUDIT_ACTION_LABEL: Record<string, string> = {
  "support.password_reset": "Link de nova senha enviado",
  "support.sign_out": "Sessões encerradas",
  "support.email_change": "E-mail trocado pelo suporte",
  "support.suspend": "Conta suspensa",
  "support.reactivate": "Conta reativada",
  "support.resend_invite": "Convite reenviado",
  "support.unlock_attempts": "Bloqueios liberados",
  "support.closure_update": "Encerramento: andamento salvo",
  "support.closure_cancel": "Encerramento: pedido cancelado",
  "support.closure_conclude": "Encerramento concluído",
  "account.closure_requested": "Pedido de encerramento enviado",
  "account.closure_withdrawn": "Pedido de encerramento retirado",
  "impersonation.start": "Modo suporte aberto",
  "impersonation.view": "Página vista no modo suporte",
  "impersonation.end": "Modo suporte encerrado",
};

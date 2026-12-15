import { clientTerms, type ClientKind } from "@/shared/domain/client-terms";
import { formatBrPhone } from "@/shared/domain/phone";
import { DEFAULT_TIME_ZONE } from "@/shared/domain/time-zone";

/**
 * D161 — an account that D148 refuses because of a staff role asks the platform to close it. Pure: the
 * cooldown and the e-mail the support team reads. The e-mail never carries a CPF (no query reads one).
 */

/** One request per account every 24 h. */
export const CLOSURE_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export interface ClosureContract {
  version: string;
  acceptedAt: Date;
}

export interface ClosureInstitution {
  id: string;
  name: string;
  kind: ClientKind;
  status: string;
  planName: string;
  memberLimit: number;
  activeMembers: number;
  /** The newest `contrato_escola` accepted by an active admin of the institution (D126). */
  contract: ClosureContract | null;
}

export interface ClosureStore {
  id: string;
  name: string;
  status: string;
  activePartnerships: number;
  /** The newest `termo_parceiro` accepted by an active owner of the store (D126). */
  contract: ClosureContract | null;
}

export interface ClosureRole {
  role: "super_admin" | "network_admin" | "school_admin" | "school_staff" | "partner_owner";
  network: { id: string; name: string } | null;
  institution: ClosureInstitution | null;
  store: ClosureStore | null;
}

export interface ClosureAccount {
  id: string;
  fullName: string;
  email: string;
  /** Active roles only; an empty list means D148 does not block this account for a role. */
  roles: ClosureRole[];
}

export interface ClosureContact {
  name: string;
  email: string;
  /** E.164 or null. */
  phone: string | null;
  bestTime: string | null;
  message: string;
}

/** When the account may send the next request, or null when it may send now. */
export function nextClosureRequestAt(lastRequestedAt: Date | null, now: Date): Date | null {
  if (!lastRequestedAt) return null;
  const next = new Date(lastRequestedAt.getTime() + CLOSURE_COOLDOWN_MS);
  return next > now ? next : null;
}

/** "11/12/2026, 14:30" in Brasília time. */
export function closureDateTime(at: Date): string {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: DEFAULT_TIME_ZONE, dateStyle: "short", timeStyle: "short" }).format(at);
}

const STATUS_LABEL: Readonly<Record<string, string>> = {
  trial: "em teste", active: "ativa", suspended: "suspensa", cancelled: "cancelada", pending: "pendente", paused: "pausada", blocked: "bloqueada",
};
const status = (value: string) => STATUS_LABEL[value] ?? value;

const contractLine = (label: string, c: ClosureContract | null) =>
  c ? `${label}: versão ${c.version}, aceito em ${closureDateTime(c.acceptedAt)}` : `${label}: nenhum aceite registrado`;

/** One role with its scope, plan and contract, for the e-mail (D161) and the admin page (D163). */
export function closureRoleLines(r: ClosureRole): string[] {
  if (r.role === "super_admin") return ["Papel: super admin da plataforma"];
  if (r.role === "network_admin") return [`Papel: administração da rede ${r.network?.name ?? "—"} (rede ${r.network?.id ?? "—"})`];
  if (r.role === "partner_owner") {
    const s = r.store;
    if (!s) return ["Papel: dono de loja (loja não encontrada)"];
    return [
      `Papel: dono da loja ${s.name} (loja ${s.id}), situação ${status(s.status)}`,
      contractLine("Termo do parceiro", s.contract),
      `Parcerias ativas: ${s.activePartnerships}`,
    ];
  }
  const i = r.institution;
  if (!i) return [`Papel: ${r.role} (instituição não encontrada)`];
  const t = clientTerms(i.kind);
  const who = r.role === "school_admin" ? t.Admin : t.Staff;
  return [
    `Papel: ${who} da ${t.org} ${i.name} (instituição ${i.id}), tipo ${t.org}, situação ${status(i.status)}`,
    `Plano: ${i.planName}, limite de ${i.memberLimit} membros, ${i.activeMembers} ativos`,
    contractLine("Contrato da instituição", i.contract),
  ];
}

const MAIL_MESSAGE_LINES = 30;

/**
 * The lines of the e-mail to the support team. Every value is plain text; the mail template escapes
 * each line, and a line that starts with "## " is a section title. The request IP itself stays out (it is personal data): the audit row keeps it.
 */
export function closureMailLines(account: ClosureAccount, contact: ClosureContact, at: Date, ipRecorded: boolean): { subject: string; lines: string[] } {
  // "## " opens a section in the template: the person's text must never open one.
  const message = contact.message.split(/\r?\n/).map((l) => l.trim().replace(/^#+\s*/, "")).filter(Boolean);
  return {
    subject: `[Izcool pass] Pedido de encerramento de conta: ${account.fullName}`,
    lines: [
      `Pedido enviado em ${closureDateTime(at)} (horário de Brasília).`,
      "## Quem procurar",
      `Contato: ${contact.name}`,
      `E-mail de contato: ${contact.email}`,
      `Telefone de contato: ${contact.phone ? formatBrPhone(contact.phone) : "não informado"}`,
      `Melhor horário ou forma de contato: ${contact.bestTime ?? "não informado"}`,
      "## Mensagem",
      // The template cuts long mails: a message of many short lines must not push the account data out.
      ...message.slice(0, MAIL_MESSAGE_LINES),
      ...(message.length > MAIL_MESSAGE_LINES ? ["(a mensagem continua no painel)"] : []),
      "## Conta",
      `Nome: ${account.fullName}`,
      `E-mail de login: ${account.email}`,
      `Conta: ${account.id}`,
      ...account.roles.flatMap((r) => ["## Acesso e contrato", ...closureRoleLines(r)]),
      "## Registro",
      `IP do pedido: ${ipRecorded ? "registrado na auditoria (account.closure_requested)" : "não informado pela conexão"}`,
      "Responder a este e-mail leva a resposta para o e-mail de contato informado.",
    ],
  };
}

/** The audit `after`: ids and roles only. No message, no contact data (audit rows are kept without a purge, V13). */
export function closureAuditAfter(account: ClosureAccount, contact: ClosureContact) {
  return {
    roles: account.roles.map((r) => ({ role: r.role, network_id: r.network?.id ?? null, school_id: r.institution?.id ?? null, partner_id: r.store?.id ?? null })),
    contact_phone: contact.phone !== null,
  };
}

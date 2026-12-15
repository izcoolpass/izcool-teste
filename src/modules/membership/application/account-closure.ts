import { z } from "zod";
import type { RateLimiter, RateRule, SecurityEventSink } from "@/modules/security";
import { parseBrPhone } from "@/shared/domain/phone";
import { singleLineText, stripInvisible } from "@/shared/domain/text";
import { fail, failFromZod, ok, type Result } from "@/shared/kernel/result";
import { closureAuditAfter, closureMailLines, nextClosureRequestAt, type ClosureAccount, type ClosureContact } from "../domain/account-closure";

/** D161 — per client IP, on top of the one-per-24 h rule the transaction enforces per account. */
export const CLOSURE_RATE_IP: RateRule = { bucket: "account_closure.ip", limit: 5, windowSeconds: 3600 };

const line = (max: number) => z.string().transform(singleLineText).pipe(z.string().max(max, `Use até ${max} caracteres.`));

export const closureInput = z.object({
  contactName: line(100).pipe(z.string().min(2, "Informe o nome de quem vamos procurar.")),
  contactEmail: z.string().trim().toLowerCase().min(1, "Informe o e-mail de contato.").max(160, "Use até 160 caracteres.").pipe(z.email("Informe um e-mail válido.")),
  contactPhone: z
    .string()
    .trim()
    .transform((value, ctx) => {
      if (value === "") return null;
      const phone = parseBrPhone(value);
      if (phone === null) ctx.addIssue({ code: "custom", message: "Informe o telefone com DDD, como (62) 99999-9999." });
      return phone ?? z.NEVER;
    }),
  bestTime: line(200).transform((v) => (v === "" ? null : v)),
  message: z
    .string()
    .transform((v) => stripInvisible(v.replace(/\r\n?/g, "\n")).trim())
    .pipe(z.string().min(10, "Escreva o motivo com pelo menos 10 caracteres.").max(1000, "Use até 1000 caracteres.")),
});

export interface RawClosureRequest {
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  bestTime: string;
  message: string;
}

/** What one request writes, built from the account as the transaction reads it. */
export interface ClosureSubmission {
  contact: ClosureContact;
  mail: { to: string[]; replyTo: string; subject: string; body: string };
  auditAfter: ReturnType<typeof closureAuditAfter>;
}

export type ClosureOutcome = "sent" | "no_role" | "already_open" | { tooSoon: Date };

export interface AccountClosureStore {
  /** The account with its active roles, or null when the account row is gone. */
  account(accountId: string): Promise<ClosureAccount | null>;
  /** When the last request of the account was recorded (audit `account.closure_requested`). */
  lastRequestAt(accountId: string): Promise<Date | null>;
  /** When the open request of the account was sent (D163), or null when none is open. */
  openRequestAt(accountId: string): Promise<Date | null>;
  /** ONE transaction: cancels the account's own open request + audit. False when none is open. */
  withdraw(actor: ClosureActor): Promise<boolean>;
  /**
   * ONE transaction: locks the account, re-reads it and its last request, and when allowed writes the
   * request (D163), the audit row and queues the mail (outbox) built by `compose`.
   */
  submit(actor: ClosureActor, compose: (account: ClosureAccount, now: Date) => ClosureSubmission): Promise<ClosureOutcome>;
}

export interface AccountClosureDeps {
  store: AccountClosureStore;
  /** contato@ plus the D118 alert list (ALERT_EMAIL_TO). */
  recipients(): string[];
  limiter: RateLimiter;
  events: SecurityEventSink;
  /** Delivers queued mail after the response (best effort; the cron retries the rest). */
  deliverSoon(): void;
  now(): Date;
}

export interface ClosureActor {
  accountId: string;
  requestIp: string | null;
}

export interface ClosureStatus {
  /** True only for an account that D148 refuses because of an active role. */
  eligible: boolean;
  /** When the open request was sent (the person may withdraw it); null = none is open. */
  openSince: string | null;
  /** With no open request: when the next one may go out; null = now. */
  nextAllowedAt: string | null;
}

const TOO_SOON = (next: Date, now: Date) => fail("PRECONDITION_FAILED", { message: "Você já enviou um pedido nas últimas 24 horas. A nossa equipe vai entrar em contato.", retryAfterSeconds: Math.max(1, Math.ceil((next.getTime() - now.getTime()) / 1000)) });
const ALREADY_OPEN = () => fail("PRECONDITION_FAILED", { message: "Você já tem um pedido em andamento. A nossa equipe vai entrar em contato." });
const NO_ROLE = () => fail("PRECONDITION_FAILED", { message: "Sua conta não tem acesso de equipe. Use Excluir conta nesta página." });

/** D161/D163 — what the account page shows: whether the form applies, the open request, or when the next one may go out. */
export async function accountClosureStatus(deps: Pick<AccountClosureDeps, "store" | "now">, actor: ClosureActor): Promise<ClosureStatus> {
  const [account, last, open] = await Promise.all([deps.store.account(actor.accountId), deps.store.lastRequestAt(actor.accountId), deps.store.openRequestAt(actor.accountId)]);
  const next = open ? null : nextClosureRequestAt(last, deps.now());
  return { eligible: (account?.roles.length ?? 0) > 0, openSince: open?.toISOString() ?? null, nextAllowedAt: next?.toISOString() ?? null };
}

/** D161 — "Pedir o encerramento da conta": one e-mail to the support team and the alert list, audited. */
export async function requestAccountClosure(deps: AccountClosureDeps, actor: ClosureActor, raw: RawClosureRequest): Promise<Result<{ sent: true }>> {
  const parsed = closureInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const input = parsed.data;

  if (actor.requestIp) {
    const verdict = await deps.limiter.hit([{ rule: CLOSURE_RATE_IP, key: actor.requestIp }]);
    if (!verdict.allowed) {
      await deps.events.record({ kind: "rate_limit.account_closure", severity: "warning", statusCode: 429, actorAccountId: actor.accountId, ip: actor.requestIp });
      return fail("RATE_LIMITED", { retryAfterSeconds: verdict.retryAfterSeconds });
    }
  }

  const contact: ClosureContact = { name: input.contactName, email: input.contactEmail, phone: input.contactPhone, bestTime: input.bestTime, message: input.message };
  const to = deps.recipients();
  const outcome = await deps.store.submit(actor, (account, now) => {
    const mail = closureMailLines(account, contact, now, actor.requestIp !== null);
    return { contact, mail: { to, replyTo: contact.email, subject: mail.subject, body: mail.lines.join("\n") }, auditAfter: closureAuditAfter(account, contact) };
  });
  if (outcome === "no_role") return NO_ROLE();
  if (outcome === "already_open") return ALREADY_OPEN();
  if (outcome !== "sent") return TOO_SOON(outcome.tooSoon, deps.now());
  deps.deliverSoon();
  return ok({ sent: true });
}

/** D163 — the person takes back a request made by mistake. The account was never changed, so nothing else is undone. */
export async function withdrawAccountClosure(deps: Pick<AccountClosureDeps, "store">, actor: ClosureActor): Promise<Result<{ withdrawn: true }>> {
  if (!(await deps.store.withdraw(actor))) return fail("PRECONDITION_FAILED", { message: "Você não tem um pedido em andamento. Atualize a página." });
  return ok({ withdrawn: true });
}

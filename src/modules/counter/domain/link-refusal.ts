import { DEVICE_TTL_DAYS } from "@/shared/domain/counter-access";
import { hourLabel } from "@/shared/domain/date-time";
import type { ErrorCode } from "@/shared/kernel/errors";
import type { ErrorBody, Result } from "@/shared/kernel/result";

/**
 * D159 — why the counter link said no, typed so the screens can explain it. Every message points to the
 * store owner ("o responsável da loja"), never to the school. Pure.
 */
export type LinkRefusal =
  | { reason: "link_unknown" }
  | { reason: "store_paused"; storeName: string }
  | { reason: "device_not_enrolled" }
  | { reason: "device_revoked" }
  | { reason: "device_expired" }
  | { reason: "wrong_store_code"; attemptsLeft: number | null }
  | { reason: "store_code_locked"; until: string; untilLabel: string }
  | { reason: "wrong_pin"; attemptsLeft: number | null }
  | { reason: "pin_locked"; until: string; untilLabel: string };

export type LinkRefusalReason = LinkRefusal["reason"];

/** A failed Result that also carries the typed refusal (still a plain `Result` for every existing caller). */
export type LinkRefusalError = ErrorBody & { refusal: LinkRefusal };

const OWNER = "responsável da loja";
const ASK_CODE = `Peça o código da loja ao ${OWNER} para liberar este aparelho de novo.`;

const tries = (n: number) => (n === 1 ? "Resta 1 tentativa" : `Restam ${n} tentativas`);

export function refusalText(r: LinkRefusal): { code: ErrorCode; message: string } {
  switch (r.reason) {
    case "link_unknown": return { code: "NOT_FOUND", message: `Este link do balcão não existe ou foi trocado. Peça o link atual ao ${OWNER}.` };
    case "store_paused": return { code: "PRECONDITION_FAILED", message: `O balcão de ${r.storeName} está pausado no momento. Fale com o ${OWNER}.` };
    case "device_not_enrolled": return { code: "UNAUTHENTICATED", message: `Este aparelho ainda não está liberado. Digite o código da loja; quem tem o código é o ${OWNER}.` };
    case "device_revoked": return { code: "UNAUTHENTICATED", message: `Este aparelho foi desconectado do balcão. ${ASK_CODE}` };
    case "device_expired": return { code: "UNAUTHENTICATED", message: `Este aparelho ficou ${DEVICE_TTL_DAYS} dias sem uso e foi desconectado. ${ASK_CODE}` };
    case "wrong_store_code":
      return { code: "FORBIDDEN", message: r.attemptsLeft === null ? `Código da loja incorreto. Confira com o ${OWNER}.` : `Código da loja incorreto. ${tries(r.attemptsLeft)}.` };
    case "store_code_locked": return { code: "RATE_LIMITED", message: `Muitas tentativas de código. Tente de novo depois das ${r.untilLabel} ou fale com o ${OWNER}.` };
    case "wrong_pin": return { code: "FORBIDDEN", message: r.attemptsLeft === null ? "PIN incorreto." : `PIN incorreto. ${tries(r.attemptsLeft)} antes do bloqueio.` };
    case "pin_locked": return { code: "RATE_LIMITED", message: `PIN bloqueado por muitas tentativas até ${r.untilLabel}. Se precisar, fale com o ${OWNER}.` };
  }
}

/** The form field a refusal belongs to, so the existing forms highlight it. */
const FIELD: Partial<Record<LinkRefusalReason, string>> = { wrong_store_code: "code", wrong_pin: "pin" };

export function refuse(refusal: LinkRefusal, retryAfterSeconds?: number): Result<never> {
  const { code, message } = refusalText(refusal);
  const field = FIELD[refusal.reason];
  const error: LinkRefusalError = { code, message, refusal, ...(field ? { fields: { [field]: [message] } } : {}), ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}) };
  return { success: false, error };
}

const REASONS: ReadonlySet<string> = new Set<LinkRefusalReason>([
  "link_unknown", "store_paused", "device_not_enrolled", "device_revoked", "device_expired", "wrong_store_code", "store_code_locked", "wrong_pin", "pin_locked",
]);

/** The typed refusal inside a failed counter-link Result (or a form state), or null. */
export function linkRefusalOf(state: { success: boolean; error?: unknown } | null | undefined): LinkRefusal | null {
  if (!state || state.success || typeof state.error !== "object" || state.error === null) return null;
  const refusal = (state.error as { refusal?: { reason?: unknown } }).refusal;
  return refusal && typeof refusal.reason === "string" && REASONS.has(refusal.reason) ? (refusal as LinkRefusal) : null;
}

/** "14h35" in the store's time zone. */
export function clockLabel(at: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("pt-BR", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  return hourLabel(`${get("hour")}:${get("minute")}`);
}

/** A lock that ends `retryAfterSeconds` from `now`, as the refusal carries it. */
export function lockUntil(now: number, retryAfterSeconds: number, timeZone: string): { until: string; untilLabel: string } {
  const at = new Date(now + retryAfterSeconds * 1000);
  return { until: at.toISOString(), untilLabel: clockLabel(at, timeZone) };
}

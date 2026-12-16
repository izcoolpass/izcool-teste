import { z } from "zod";
import { ERROR_CODES } from "@/shared/kernel/errors";
import { fail, failFromZod, ok, type Result } from "@/shared/kernel/result";
import { RATE_LIMITS } from "./limits";
import type { RateLimiter, SecurityEventSink } from "./ports";

/** D164 — what "Enviar ao suporte" sends: where it happened, what the screen said and the codes. Never what the person typed. */
export const errorReportInput = z.object({
  code: z.enum(ERROR_CODES),
  /** The path only: a query string can carry a search (a name, an e-mail). */
  path: z.string().max(300).regex(/^\/[^?#\s]*$/),
  title: z.string().trim().max(150),
  digest: z.string().regex(/^[\w@:.-]{1,64}$/).nullable(),
  /** D172 — the version the person had open; a tab from before the last release still says the old one, or nothing. */
  version: z.string().regex(/^[\d.]{1,20}$/).optional(),
});

export async function reportError(
  deps: { limiter: RateLimiter; events: SecurityEventSink },
  actor: { accountId: string | null; ip: string | null; userAgent: string | null },
  raw: unknown,
): Promise<Result<{ sent: true }>> {
  const parsed = errorReportInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const verdict = await deps.limiter.hit([{ rule: RATE_LIMITS.errorReport, key: actor.accountId ?? actor.ip ?? "unknown" }]);
  if (!verdict.allowed) return fail("RATE_LIMITED", { retryAfterSeconds: verdict.retryAfterSeconds });
  const { code, path, title, digest, version } = parsed.data;
  await deps.events.record({
    kind: "user.error_report", severity: "warning", actorAccountId: actor.accountId, ip: actor.ip, userAgent: actor.userAgent,
    path, message: `${title} (${code}${version ? `, versão ${version}` : ""})`, ...(digest ? { digest } : {}),
  });
  return ok({ sent: true });
}

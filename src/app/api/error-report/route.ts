import { sessionState } from "@/modules/identity";
import { rateLimiter, reportError, securityEvents } from "@/modules/security";
import { requestContext } from "@/shared/infrastructure/http/request-context";
import { httpStatusFor } from "@/shared/kernel/errors";
import { fail } from "@/shared/kernel/result";

/**
 * D164 — public: errors also happen before the login. The account comes from the session when there is one.
 * JSON only: another site cannot post it without a CORS preflight, which is never answered.
 */
export async function POST(request: Request) {
  const refuse = () => Response.json(fail("VALIDATION_FAILED", { message: "Corpo inválido." }), { status: 400 });
  if (!request.headers.get("content-type")?.startsWith("application/json")) return refuse();
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return refuse();
  }
  const [{ ip, userAgent }, session] = await Promise.all([requestContext(), sessionState()]);
  const accountId = "claims" in session ? session.claims.accountId : null;
  const result = await reportError({ limiter: rateLimiter, events: securityEvents }, { accountId, ip, userAgent }, body);
  return Response.json(result, { status: result.success ? 200 : httpStatusFor(result.error.code) });
}

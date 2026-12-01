import { recordPushSignal } from "@/modules/notifications";
import { requestContext } from "@/shared/infrastructure/http/request-context";
import { fail } from "@/shared/kernel/result";

/**
 * D155 — public and anonymous: the service worker reports "displayed" or "clicked" for a signed send id.
 * POST { sid, sig, signal }. 204 whenever the body is well formed (a wrong signature or an unknown id looks the same),
 * 400 for a malformed body, 429 past the per-IP limit. No cookie, no account.
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(fail("VALIDATION_FAILED", { message: "Corpo inválido." }), { status: 400 });
  }
  const { ip } = await requestContext();
  const result = await recordPushSignal(body, ip);
  if (result.success) return new Response(null, { status: 204 });
  return Response.json(result, { status: result.error.code === "RATE_LIMITED" ? 429 : 400 });
}

import { requireActor } from "@/modules/identity";
import { partnerLogoFile, partnersDeps } from "@/modules/partners";
import { AREAS } from "@/shared/domain/access";

/** One week: the file name changes with every upload, so a kept copy is never stale. */
const LOGO_BROWSER_CACHE_SECONDS = 7 * 24 * 60 * 60;

/**
 * D102 — the CURRENT logo of a store the viewer may read (RLS), from the private bucket. Kept by
 * THIS browser only (private). Errors use the Result envelope.
 */
export async function GET(_request: Request, { params }: RouteContext<"/api/parceiros/[partnerId]/[file]">) {
  const actor = await requireActor(AREAS);
  const result = await partnerLogoFile(partnersDeps(), { accountId: actor.accountId, requestIp: actor.requestIp }, await params);
  if (!result.success) {
    const limited = result.error.code === "RATE_LIMITED";
    return Response.json(result, {
      status: limited ? 429 : 404,
      headers: { "Cache-Control": "private, no-store", ...(limited ? { "Retry-After": String(result.error.retryAfterSeconds ?? 60) } : {}) },
    });
  }
  return new Response(result.data.webp, {
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": `private, max-age=${LOGO_BROWSER_CACHE_SECONDS}, immutable`,
      "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

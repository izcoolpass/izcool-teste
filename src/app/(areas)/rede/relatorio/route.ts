import { requireActor } from "@/modules/identity";
import { networkReport, networkReportDeps } from "@/modules/tenancy";
import { httpStatusFor } from "@/shared/kernel/errors";
import { supportModeRefusal } from "@/shared/kernel/support-mode";

/**
 * D94 — the network panel as a CSV download (`?periodo=7d|30d|90d|mes`). Counts per unit only, for
 * the viewer's own networks (RLS). Never cached; errors use the Result envelope.
 */
export async function GET(request: Request) {
  const actor = await requireActor("rede");
  if (actor.impersonation) return supportModeRefusal();
  const query = Object.fromEntries(new URL(request.url).searchParams);
  const result = await networkReport(networkReportDeps(), { accountId: actor.accountId, requestIp: actor.requestIp }, query);
  if (!result.success) {
    const headers: Record<string, string> = { "Cache-Control": "private, no-store" };
    if (result.error.code === "RATE_LIMITED") headers["Retry-After"] = String(result.error.retryAfterSeconds ?? 60);
    return Response.json(result, { status: httpStatusFor(result.error.code), headers });
  }
  return new Response(result.data.csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${result.data.filename}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

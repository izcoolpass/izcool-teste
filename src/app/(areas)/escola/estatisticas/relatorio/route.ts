import { requireActor } from "@/modules/identity";
import { monthlyReport, ownStatisticsActor, reportDeps } from "@/modules/statistics";
import { httpStatusFor } from "@/shared/kernel/errors";
import { supportModeRefusal } from "@/shared/kernel/support-mode";

/**
 * D153 — the school's monthly report as a PDF (`?mes=YYYY-MM`: the last 12 complete months or the current one).
 * The school is the session profile's, never the URL. Never cached; errors use the Result envelope.
 */
export async function GET(request: Request) {
  const actor = await requireActor("escola");
  if (actor.impersonation) return supportModeRefusal();
  const query = Object.fromEntries(new URL(request.url).searchParams);
  const result = await monthlyReport(reportDeps(), { ...ownStatisticsActor(actor), requestIp: actor.requestIp }, "escola", query);
  if (!result.success) {
    const headers: Record<string, string> = { "Cache-Control": "private, no-store" };
    if (result.error.code === "RATE_LIMITED") headers["Retry-After"] = String(result.error.retryAfterSeconds ?? 60);
    return Response.json(result, { status: result.error.code === "VALIDATION_FAILED" ? 400 : httpStatusFor(result.error.code), headers });
  }
  return new Response(Buffer.from(result.data.pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${result.data.filename}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

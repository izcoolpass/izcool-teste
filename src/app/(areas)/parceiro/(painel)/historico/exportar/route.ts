import { historyDeps, storeHistoryExport, storeViewer } from "@/modules/history";
import { requireActor } from "@/modules/identity";
import { httpStatusFor } from "@/shared/kernel/errors";
import { supportModeRefusal } from "@/shared/kernel/support-mode";

/**
 * US9.2 — the store history as a spreadsheet, with the same filters as the screen (`de`, `ate`,
 * `situacao`). The newest 5,000 rows, 10 downloads per 5 minutes per account. Never cached; errors
 * use the Result envelope.
 */
export async function GET(request: Request) {
  const actor = await requireActor("parceiro");
  if (actor.impersonation) return supportModeRefusal();
  const query = Object.fromEntries(new URL(request.url).searchParams);
  const result = await storeHistoryExport(historyDeps(), storeViewer(actor), query);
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

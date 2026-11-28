import { counterPhotoFile } from "@/modules/counter";
import { linkSession } from "../../session";

const NOT_FOUND = { success: false, error: { code: "NOT_FOUND", message: "Não encontrado." } } as const;

/**
 * D139 — a member photo for the attendant's counter: needs a valid link, a released device, a live
 * shift of the attendant the link was signed for, an unexpired link and a database check. Never cached,
 * never shared. It lives under /balcao/<code> because the shift cookie is only sent inside that path.
 */
export async function GET(_request: Request, { params }: RouteContext<"/balcao/[codigo]/foto/[token]">) {
  const { codigo, token } = await params;
  const { deps, state, actor } = await linkSession(codigo);
  const result = state && actor ? await counterPhotoFile(deps, actor, token) : null;
  if (!result?.success) return Response.json(NOT_FOUND, { status: 404, headers: { "Cache-Control": "private, no-store" } });
  return new Response(result.data.webp, {
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": "private, no-store",
      "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

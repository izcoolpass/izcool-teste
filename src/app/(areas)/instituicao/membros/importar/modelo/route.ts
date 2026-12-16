import { requireActor } from "@/modules/identity";
import { IMPORT_TEMPLATE } from "@/modules/membership";
import { kindToRegister } from "../../../_membros/copy";

/** The CSV template of one kind (`?tipo=`), with a BOM so Excel pt-BR opens the accents right. */
export async function GET(request: Request): Promise<Response> {
  const actor = await requireActor("escola");
  const kind = kindToRegister(new URL(request.url).searchParams.get("tipo") ?? undefined, actor.profile.clientKind);
  if (!kind) return new Response(null, { status: 404, headers: { "cache-control": "private, no-store" } });
  return new Response(`\uFEFF${IMPORT_TEMPLATE[kind]}\r\n`, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="modelo-${kind === "student" ? "alunos" : "funcionarios"}.csv"`,
      "cache-control": "private, no-store",
    },
  });
}

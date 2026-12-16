import { anyJobLate, jobRows } from "@/modules/security";
import { log } from "@/shared/infrastructure/logger";
import { fail, ok } from "@/shared/kernel/result";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "no-store" } as const;

/**
 * D173 — the uptime monitor reads this: 503 when a daily job has not worked for more than a day. A job
 * that stopped cannot report itself. Public, so it never says which one: /admin/sistema does.
 */
export async function GET() {
  try {
    const late = anyJobLate(await jobRows(), new Date());
    return Response.json(late ? fail("UNAVAILABLE", { message: "Uma tarefa diária está atrasada." }) : ok({ status: "ok" }), { status: late ? 503 : 200, headers: NO_STORE });
  } catch (error) {
    log.error("job health could not be read", {}, error);
    return Response.json(fail("UNAVAILABLE"), { status: 503, headers: NO_STORE });
  }
}

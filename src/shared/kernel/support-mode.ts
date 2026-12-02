import { fail } from "./result";

/** D157: downloads (reports, exports) spend the person's budgets and are data egress, so support mode refuses them. */
export function supportModeRefusal(): Response {
  return Response.json(fail("FORBIDDEN", { message: "No modo suporte não dá para baixar relatórios nem exportações." }), {
    status: 403,
    headers: { "Cache-Control": "private, no-store" },
  });
}

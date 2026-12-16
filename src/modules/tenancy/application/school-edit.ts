import { fail, failFromZod, ok, type Result } from "@/shared/kernel/result";
import { NOTHING_CHANGED_MESSAGE, planSchoolEdit, schoolEditInput } from "../domain/school-edit";
import type { SchoolEditDeps } from "./edit-ports";
import type { TenancyActor } from "./ports";

/**
 * D133 — the super admin edits a school's data as support, with a reason of at least 10 characters.
 * Only changed fields are written; one transaction holds the update and its audit row. The branding
 * the coordination keeps in /instituicao/configuracoes (logo, color, value capture) is not part of this form.
 */
export async function adminEditSchool(deps: SchoolEditDeps, actor: TenancyActor, raw: Record<string, string>): Promise<Result<{ changed: string[] }>> {
  if (!actor.isSuperAdmin) return fail("FORBIDDEN");
  const parsed = schoolEditInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const patch = parsed.data;

  const outcome = await deps.edits.edit({ schoolId: patch.schoolId, reason: patch.reason }, (current, facts) => planSchoolEdit(current, patch, facts), actor);
  if (outcome === "not_found") return fail("NOT_FOUND");
  if ("refusal" in outcome) {
    const r = outcome.refusal;
    if (r.reason === "nothing_changed") return fail("PRECONDITION_FAILED", { message: NOTHING_CHANGED_MESSAGE });
    return fail("VALIDATION_FAILED", { fields: r.fields });
  }
  if ("conflicts" in outcome) return fail("CONFLICT", { message: "Alguns dados já estão em uso por outra escola.", fields: outcome.conflicts });
  return ok({ changed: outcome.changed });
}

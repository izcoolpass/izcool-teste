import { z } from "zod";
import { fail, failFromZod, ok, type Result } from "@/shared/kernel/result";
import { RATE_LIMITS } from "@/modules/security";
import { EDIT_REASON_MIN, memberEditInput, NOTHING_CHANGED_MESSAGE, planMemberEdit, type EditMode } from "../domain/member-edit";
import { clientTerms, type ClientKind } from "@/shared/domain/client-terms";
import { maskCpf } from "@/shared/domain/cpf";
import type { EditDecision, MemberEditDeps, PlatformActor, StoredMember } from "./edit-ports";
import type { MembershipActor } from "./ports";
import { PROBE_RULES } from "./members";
import { throttle } from "./throttle";

const WRITE_RULES = { account: RATE_LIMITS.memberWriteAccount, school: RATE_LIMITS.memberWriteSchool };

/** The sealed CPF as the audit may see it. A value that no longer opens shows as fully masked rather than blocking the edit. */
function maskedCpfOf(deps: MemberEditDeps, sealed: string): string {
  try {
    return maskCpf(deps.cpf.open(sealed));
  } catch {
    return maskCpf("");
  }
}

type Identity = { accountId: string; requestIp: string | null; clientKind?: ClientKind | null };

async function run(deps: MemberEditDeps, mode: EditMode, schoolId: string, who: Identity, raw: Record<string, string>): Promise<Result<{ changed: string[] }>> {
  if (!z.uuid().safeParse(schoolId).success) return fail("NOT_FOUND");
  const scoped = { ...who, schoolId };
  const limited = await throttle(deps, scoped, WRITE_RULES, "member_write");
  if (limited) return limited;
  const today = await deps.store.schoolToday(schoolId, scoped);
  if (!today) return fail("NOT_FOUND");
  const parsed = memberEditInput(today).safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const patch = parsed.data;
  const reason = patch.reason === "" ? null : patch.reason;
  if (mode === "admin" && (reason?.length ?? 0) < EDIT_REASON_MIN) {
    const message = `Explique o motivo (mínimo ${EDIT_REASON_MIN} caracteres).`;
    return fail("VALIDATION_FAILED", { message, fields: { reason: [message] } });
  }

  const decide = (stored: StoredMember): EditDecision => {
    const plan = planMemberEdit({ ...stored, cpfMasked: maskedCpfOf(deps, stored.cpfSealed) }, patch, { mode, today, digest: deps.cpf.digest });
    if (!plan.ok) return plan;
    const cpf = plan.changes.cpf;
    return { ok: true, plan, cpf: cpf ? { digest: deps.cpf.digest(cpf), sealed: deps.cpf.seal(cpf) } : null };
  };
  const outcome = await deps.edits.edit({ schoolId, memberId: patch.memberId, kind: patch.kind, mode, reason }, decide, who);

  if (outcome === "not_found") return fail("NOT_FOUND");
  if (outcome === "own_card") return fail("FORBIDDEN", { message: "Você não edita a sua própria carteirinha. Peça a outra pessoa da equipe." });
  if ("refusal" in outcome) {
    const r = outcome.refusal;
    if (r.reason === "nothing_changed") return fail("PRECONDITION_FAILED", { message: NOTHING_CHANGED_MESSAGE });
    if (r.reason === "locked") return fail("PRECONDITION_FAILED", { message: Object.values(r.fields)[0]?.[0] ?? "Esse dado não pode mudar agora.", fields: r.fields });
    return fail("VALIDATION_FAILED", { fields: r.fields });
  }
  if ("conflicts" in outcome) {
    // "This CPF is taken" is an answer about a person: it spends the probe budget, which fails closed.
    if (outcome.conflicts.cpf) {
      const probe = await throttle(deps, scoped, PROBE_RULES, "cpf_probe", { failClosed: true });
      if (probe) return probe;
    }
    return fail("CONFLICT", { message: `Alguns dados já estão em uso nesta ${clientTerms(who.clientKind).org}.`, fields: outcome.conflicts });
  }
  return ok({ changed: outcome.changed });
}

/**
 * D128 — school staff (coordination or secretaria) edit a member of their OWN school. Name, CPF,
 * birth date and e-mail are locked once the person has an account; everything else is editable at
 * any time. Only changed fields are written and audited; nothing changed is an error.
 */
export async function editMember(deps: MemberEditDeps, actor: MembershipActor, raw: Record<string, string>): Promise<Result<{ changed: string[] }>> {
  if (!actor.schoolId) return fail("FORBIDDEN");
  return run(deps, "school", actor.schoolId, actor, raw);
}

/** D128 — the super admin edits anything of a member of any school, with a reason of at least 10 characters. */
export async function adminEditMember(deps: MemberEditDeps, actor: PlatformActor, schoolId: string, raw: Record<string, string>): Promise<Result<{ changed: string[] }>> {
  if (!actor.isSuperAdmin) return fail("FORBIDDEN");
  return run(deps, "admin", schoolId, actor, raw);
}

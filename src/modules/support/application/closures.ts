import { z } from "zod";
import { fail, ok, type Result } from "@/shared/kernel/result";
import { closureProgressInput, soleAdminMessage, soleAdminSelfMessage } from "../domain/closure";
import { adminPasswordSchema, reasonSchema } from "../domain/support";
import type { ClosureDetail, ClosurePage } from "./closure-ports";
import { confirmAdmin, openAction, recordSupportEvent } from "./guard";
import type { SupportActor, SupportDeps } from "./ports";

type Raw = Record<string, unknown>;
const cancelInput = z.object({ accountId: z.uuid(), requestId: z.uuid(), reason: reasonSchema });
const concludeInput = cancelInput.extend({ adminPassword: adminPasswordSchema });

const NOT_OPEN = () => fail("PRECONDITION_FAILED", { message: "Este pedido não está mais aberto. Atualize a página." });
const NOT_FOUND = () => fail("NOT_FOUND", { message: "Não encontramos este pedido." });

/** D163 — every closure request, the open ones first. */
export async function listClosures(deps: Pick<SupportDeps, "closures">, actor: SupportActor, page: number): Promise<Result<ClosurePage>> {
  return actor.isSuperAdmin ? ok(await deps.closures.list(page)) : fail("FORBIDDEN");
}

/** D163 — one request, with the roles the account holds now and what still blocks the conclusion. */
export async function closureDetail(deps: Pick<SupportDeps, "closures">, actor: SupportActor, requestId: string): Promise<Result<ClosureDetail>> {
  if (!actor.isSuperAdmin) return fail("FORBIDDEN");
  const id = z.uuid().safeParse(requestId);
  const record = id.success ? await deps.closures.find(id.data) : null;
  if (!record) return NOT_FOUND();
  const [roles, soleAdminOf] = await Promise.all([deps.closures.rolesOf(record.accountId), deps.closures.soleAdminOf(record.accountId)]);
  return ok({ ...record, roles, soleAdminOf });
}

/** D163 — Novo / Em contato and the internal note. Only an open request changes. */
export async function updateClosure(deps: SupportDeps, actor: SupportActor, raw: Raw): Promise<Result<{ saved: true }>> {
  const opened = await openAction(deps, actor, closureProgressInput, raw);
  if (!opened.success) return opened;
  const { status, note, ...target } = opened.data.input;
  return (await deps.closures.progress(target, { status, note }, actor)) ? ok({ saved: true }) : NOT_OPEN();
}

/** D163 — a request made by mistake, or solved another way. The account was never changed; the person gets the reason by e-mail. */
export async function cancelClosure(deps: SupportDeps, actor: SupportActor, raw: Raw): Promise<Result<{ cancelled: true }>> {
  const opened = await openAction(deps, actor, cancelInput, raw);
  if (!opened.success) return opened;
  const { reason, ...target } = opened.data.input;
  if (!(await deps.closures.cancel(target, reason, actor))) return NOT_OPEN();
  deps.deliverSoon();
  return ok({ cancelled: true });
}

/**
 * D163 — removes every role of the account and ends its sessions, with the admin's password. Members,
 * stores and institutions are never touched. Refused while the person is the only one in charge of a
 * scope that is still running.
 */
export async function concludeClosure(deps: SupportDeps, actor: SupportActor, raw: Raw): Promise<Result<{ rolesRemoved: number }>> {
  const opened = await openAction(deps, actor, concludeInput, raw);
  if (!opened.success) return opened;
  const { reason, adminPassword, ...target } = opened.data.input;
  if (target.accountId === actor.accountId) return fail("PRECONDITION_FAILED", { message: "Você não pode encerrar a própria conta. Peça a outro super admin." });
  const confirmed = await confirmAdmin(deps, actor, adminPassword, "closure_conclude");
  if (!confirmed.success) return confirmed;

  const outcome = await deps.closures.conclude(target, reason, actor);
  if (outcome.kind === "not_open") return NOT_OPEN();
  if (outcome.kind === "sole_admin") return fail("PRECONDITION_FAILED", { message: outcome.scopes.map(soleAdminMessage).join(" ") });
  await recordSupportEvent(deps, actor, "closure_conclude", target.accountId, { papeis: outcome.rolesRemoved });
  deps.deliverSoon();
  return ok({ rolesRemoved: outcome.rolesRemoved });
}

/** D179 — what only the signed-in person is in charge of, in their own words; `accountId` comes from the session, never from input. */
export async function ownSoleAdminNotes(deps: { closures: Pick<SupportDeps["closures"], "soleAdminOf"> }, accountId: string): Promise<string[]> {
  return (await deps.closures.soleAdminOf(accountId)).map(soleAdminSelfMessage);
}

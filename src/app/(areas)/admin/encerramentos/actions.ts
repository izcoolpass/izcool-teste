"use server";

import { revalidatePath } from "next/cache";
import { requireActor, type FormState } from "@/modules/identity";
import { cancelClosure, concludeClosure, supportActor, supportDeps, updateClosure, type SupportActor, type SupportDeps } from "@/modules/support";
import { formText } from "@/shared/kernel/form-data";
import type { Result } from "@/shared/kernel/result";

type Handler = (deps: SupportDeps, actor: SupportActor, raw: Record<string, string>) => Promise<Result<unknown>>;

/** D163 — hidden fields are only identifiers; the use case re-checks the super admin, the request and its account. */
async function run(data: FormData, fields: readonly string[], handler: Handler): Promise<FormState> {
  const actor = supportActor(await requireActor("admin"));
  const result = await handler(supportDeps(), actor, Object.fromEntries(["accountId", "requestId", ...fields].map((f) => [f, formText(data, f)])));
  if (result.success) revalidatePath("/admin", "layout"); // the list, the detail and the mark in the menu
  return result;
}

export async function updateClosureAction(_: FormState, data: FormData): Promise<FormState> {
  return run(data, ["status", "note"], updateClosure);
}

export async function cancelClosureAction(_: FormState, data: FormData): Promise<FormState> {
  return run(data, ["reason"], cancelClosure);
}

export async function concludeClosureAction(_: FormState, data: FormData): Promise<FormState> {
  return run(data, ["reason", "adminPassword"], concludeClosure);
}

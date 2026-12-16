"use server";

import { revalidatePath } from "next/cache";
import { requireActor, type FormState } from "@/modules/identity";
import { cancelScheduled, discardDraft, privacyActor, privacyDeps, publishDocument, saveDraft } from "@/modules/privacy";
import { formChecked, formText } from "@/shared/kernel/form-data";
import type { Result } from "@/shared/kernel/result";

/**
 * Super admin actions of the legal documents (D126). Each one re-derives the actor from the session,
 * hands the raw form to its use case (which checks super admin and validates) and refreshes the pages.
 */

async function run<T>(docType: string, handler: (actor: ReturnType<typeof privacyActor>) => Promise<Result<T>>): Promise<FormState> {
  const actor = privacyActor(await requireActor("admin"));
  const result = await handler(actor);
  if (result.success) {
    revalidatePath("/admin/seguranca/documentos");
    revalidatePath(`/admin/seguranca/documentos/${docType}`);
  }
  return result;
}

export async function saveDraftAction(_: FormState, data: FormData): Promise<FormState> {
  const docType = formText(data, "docType");
  const raw = {
    docType,
    title: formText(data, "title"),
    body: formText(data, "body"),
    requiresReacceptance: formChecked(data, "requiresReacceptance"),
    effectiveOn: formText(data, "effectiveOn") || null,
  };
  return run(docType, (actor) => saveDraft(privacyDeps(), actor, raw));
}

export async function publishDocumentAction(_: FormState, data: FormData): Promise<FormState> {
  const docType = formText(data, "docType");
  const raw = {
    docType,
    title: formText(data, "title"),
    body: formText(data, "body"),
    effectiveOn: formText(data, "effectiveOn"),
    requiresReacceptance: formChecked(data, "requiresReacceptance"),
  };
  return run(docType, (actor) => publishDocument(privacyDeps(), actor, raw));
}

export async function cancelScheduledAction(_: FormState, data: FormData): Promise<FormState> {
  const raw = { docType: formText(data, "docType"), version: formText(data, "version") };
  return run(raw.docType, (actor) => cancelScheduled(privacyDeps(), actor, raw));
}

export async function discardDraftAction(_: FormState, data: FormData): Promise<FormState> {
  const raw = { docType: formText(data, "docType") };
  return run(raw.docType, (actor) => discardDraft(privacyDeps(), actor, raw));
}

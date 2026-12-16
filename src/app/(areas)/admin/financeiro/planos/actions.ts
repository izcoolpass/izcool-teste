"use server";

import type { Route } from "next";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { billingActor, billingDeps, createPlan, savePlatformPrices, updatePlan } from "@/modules/billing";
import { requireActor, type FormState } from "@/modules/identity";
import { formChecked, formText } from "@/shared/kernel/form-data";

/** Super admin actions of plans and platform prices (D132). The use case checks the role and validates. */

const PLAN_FIELDS = ["name", "monthlyPrice", "maxMembers", "description", "bullets", "sortOrder"] as const;

function planInput(data: FormData) {
  return { ...Object.fromEntries(PLAN_FIELDS.map((f) => [f, formText(data, f)])), isPublic: formChecked(data, "isPublic") };
}

function refresh() {
  revalidatePath("/admin/financeiro/planos");
  revalidatePath("/admin/financeiro");
}

export async function createPlanAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = billingActor(await requireActor("admin"));
  const result = await createPlan(billingDeps(), actor, { ...planInput(data), id: formText(data, "id") });
  if (!result.success) return result;
  refresh();
  redirect("/admin/financeiro/planos?criado=1" as Route);
}

export async function updatePlanAction(id: string, _: FormState, data: FormData): Promise<FormState> {
  const actor = billingActor(await requireActor("admin"));
  const result = await updatePlan(billingDeps(), actor, id, planInput(data));
  if (result.success) {
    refresh();
    revalidatePath(`/admin/financeiro/planos/${id}`);
  }
  return result;
}

export async function savePricesAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = billingActor(await requireActor("admin"));
  const result = await savePlatformPrices(billingDeps(), actor, {
    showPublicPrices: formChecked(data, "showPublicPrices"),
    dependentPackPrice: formText(data, "dependentPackPrice"),
    freeDependents: formText(data, "freeDependents"),
    packSize: formText(data, "packSize"),
  });
  if (result.success) refresh();
  return result;
}

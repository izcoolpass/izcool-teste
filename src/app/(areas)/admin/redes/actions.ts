"use server";

import type { Route } from "next";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireActor, type FormState } from "@/modules/identity";
import { addNetworkAdmin, correctNetworkAdminEmail, createNetwork, networkDeps, removeNetworkAdmin, renameNetwork, resendNetworkAdminInvite, tenancyActor } from "@/modules/tenancy";
import { formText, formTexts } from "@/shared/kernel/form-data";

/** D146 — super admin actions on networks. Each one re-derives the actor; the use cases check ownership and the role. */

const detail = (data: FormData) => `/admin/redes/${formText(data, "networkId")}`;

export async function createNetworkAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = tenancyActor(await requireActor("admin"));
  const result = await createNetwork(networkDeps(), actor, formTexts(data, ["name", "slug", "adminName", "adminEmail"]));
  if (!result.success) return result;
  revalidatePath("/admin/redes");
  redirect(`/admin/redes/${result.data.networkId}?criada=1` as Route);
}

export async function renameNetworkAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = tenancyActor(await requireActor("admin"));
  const result = await renameNetwork(networkDeps(), actor, formTexts(data, ["networkId", "name", "reason"]));
  if (result.success) revalidatePath("/admin/redes", "layout");
  return result;
}

export async function addNetworkAdminAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = tenancyActor(await requireActor("admin"));
  const result = await addNetworkAdmin(networkDeps(), actor, formTexts(data, ["networkId", "adminName", "adminEmail"]));
  if (result.success) revalidatePath(detail(data));
  return result;
}

export async function removeNetworkAdminAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = tenancyActor(await requireActor("admin"));
  const result = await removeNetworkAdmin(networkDeps(), actor, formTexts(data, ["networkId", "accountId", "reason"]));
  if (result.success) revalidatePath(detail(data));
  return result;
}

export async function resendNetworkInviteAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = tenancyActor(await requireActor("admin"));
  const result = await resendNetworkAdminInvite(networkDeps(), actor, formTexts(data, ["networkId", "accountId"]));
  if (result.success) revalidatePath(detail(data));
  return result;
}

export async function correctNetworkAdminEmailAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = tenancyActor(await requireActor("admin"));
  const result = await correctNetworkAdminEmail(networkDeps(), actor, formTexts(data, ["networkId", "accountId", "email"]));
  if (result.success) revalidatePath(detail(data));
  return result;
}

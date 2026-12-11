"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { requireActor, type FormState } from "@/modules/identity";
import {
  changePartnershipAsPartner, createCounterLink, createStaff, LOCATION_FORM_FIELDS, partnerActor, partnersDeps, removeLocation, removePartnerLogo, resetStaffPin, revokeCounterDevice, rotateCounterLink, saveLocation, setStaffStatus, updatePartnerProfile, updateStaff, uploadPartnerLogo,
} from "@/modules/partners";
import { cancelUseAsOwner, counterActor, generateStoreCode, ownerCancelDeps, storeCodeDeps } from "@/modules/counter";
import { deliverPendingPush } from "@/modules/notifications";
import { createBenefit, offerOwner, offersDeps, setBenefitStatus, updateBenefit } from "@/modules/offers";
import { formText } from "@/shared/kernel/form-data";
import { fail } from "@/shared/kernel/result";

/** Store owner actions. The store always comes from the active profile; hidden fields are only ids. */

const PROFILE_FIELDS = ["tradeName", "legalName", "cnpj", "categoryId", "description", "phone", "whatsapp", "instagram", "website", "avgTicket"] as const;
const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

/** D150: a published offer may have queued pushes; send them after the response, never blocking the store. */
const sendQueuedPush = () => after(() => deliverPendingPush(100).catch(() => undefined));

const fields = (data: FormData, names: readonly string[]) => Object.fromEntries(names.map((n) => [n, formText(data, n)]));

export async function updateProfileAction(_: FormState, data: FormData): Promise<FormState> {
  const result = await updatePartnerProfile(partnersDeps(), partnerActor(await requireActor("parceiro")), fields(data, PROFILE_FIELDS));
  if (result.success) revalidatePath("/parceiro", "layout");
  return result;
}

export async function uploadLogoAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = partnerActor(await requireActor("parceiro"));
  const file = data.get("logo");
  if (!(file instanceof File) || file.size === 0) return fail("VALIDATION_FAILED", { message: "Escolha o arquivo do logo.", fields: { logo: ["Escolha o arquivo do logo."] } });
  const result = await uploadPartnerLogo(partnersDeps(), actor, new Uint8Array(await file.arrayBuffer()));
  if (result.success) revalidatePath("/parceiro", "layout");
  return result;
}

export async function removeLogoAction(): Promise<FormState> {
  const result = await removePartnerLogo(partnersDeps(), partnerActor(await requireActor("parceiro")));
  if (result.success) revalidatePath("/parceiro", "layout");
  return result;
}

export async function saveLocationAction(_: FormState, data: FormData): Promise<FormState> {
  const raw = fields(data, [...LOCATION_FORM_FIELDS, ...DAYS.flatMap((d) => [`hours_${d}_open`, `hours_${d}_close`])]);
  raw.isPrimary = data.get("isPrimary") === null ? "" : "on";
  const result = await saveLocation(partnersDeps(), partnerActor(await requireActor("parceiro")), raw);
  if (result.success) revalidatePath("/parceiro", "layout");
  return result;
}

export async function removeLocationAction(_: FormState, data: FormData): Promise<FormState> {
  const result = await removeLocation(partnersDeps(), partnerActor(await requireActor("parceiro")), { locationId: formText(data, "locationId") });
  if (result.success) revalidatePath("/parceiro", "layout");
  return result;
}

export async function saveStaffAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = partnerActor(await requireActor("parceiro"));
  const raw = fields(data, ["staffId", "displayName", "locationId", "pin"]);
  const result = raw.staffId ? await updateStaff(partnersDeps(), actor, raw) : await createStaff(partnersDeps(), actor, raw);
  if (result.success) revalidatePath("/parceiro", "layout");
  return result;
}

export async function resetPinAction(_: FormState, data: FormData): Promise<FormState> {
  const result = await resetStaffPin(partnersDeps(), partnerActor(await requireActor("parceiro")), fields(data, ["staffId", "pin"]));
  if (result.success) revalidatePath("/parceiro", "layout");
  return result;
}

export async function staffStatusAction(_: FormState, data: FormData): Promise<FormState> {
  const result = await setStaffStatus(partnersDeps(), partnerActor(await requireActor("parceiro")), fields(data, ["staffId", "status"]));
  if (result.success) revalidatePath("/parceiro", "layout");
  return result;
}

/** D139 - the counter link, the attendants personal codes and their devices. */
export async function createCounterLinkAction(): Promise<FormState> {
  const result = await createCounterLink(partnersDeps(), partnerActor(await requireActor("parceiro")));
  if (result.success) revalidatePath("/parceiro/equipe");
  return result;
}

export async function rotateCounterLinkAction(): Promise<FormState> {
  const result = await rotateCounterLink(partnersDeps(), partnerActor(await requireActor("parceiro")));
  if (result.success) revalidatePath("/parceiro/equipe");
  return result;
}

/**
 * D159 — the per-attendant code is gone: the counter link is released with the STORE's code. Kept only so the
 * current team screen compiles until phase 2 replaces its dialog; it never writes anything.
 */
export async function accessCodeAction(): Promise<FormState> {
  await requireActor("parceiro");
  return fail("PRECONDITION_FAILED", { message: "Agora o balcão usa um código único da loja. Gere o código da loja na tela da equipe." });
}

/** D159 — the store's one activation code. It travels back once, in this response; every device of the store is signed out. */
export async function storeCodeAction(): Promise<FormState> {
  const result = await generateStoreCode(storeCodeDeps(), counterActor(await requireActor("parceiro")));
  if (result.success) revalidatePath("/parceiro/equipe");
  return result;
}

export async function revokeDeviceAction(_: FormState, data: FormData): Promise<FormState> {
  const result = await revokeCounterDevice(partnersDeps(), partnerActor(await requireActor("parceiro")), fields(data, ["staffId", "deviceId"]));
  if (result.success) revalidatePath("/parceiro/equipe");
  return result;
}

export async function partnershipAction(_: FormState, data: FormData): Promise<FormState> {
  const result = await changePartnershipAsPartner(partnersDeps(), partnerActor(await requireActor("parceiro")), fields(data, ["partnershipId", "action", "reason"]));
  if (result.success) revalidatePath("/parceiro", "layout");
  return result;
}

/** Offers (D103). The store comes from the profile; the school and the approval come from the database. */
const BENEFIT_FIELDS = [
  "benefitId", "partnershipId", "title", "description", "terms", "offerType", "discountType", "discountValue", "audience", "limitRule", "limitQty",
  "limitScope", "cooldownHours", "weekdays", "validFromTime", "validToTime", "startsAt", "endsAt", "maxRedemptions", "winbackDays", "progressiveEvery", "progressiveDiscountValue", "notifyMembers",
] as const;

export async function createBenefitAction(_: FormState, data: FormData): Promise<FormState> {
  const result = await createBenefit(offersDeps(), offerOwner(await requireActor("parceiro")), fields(data, BENEFIT_FIELDS));
  if (!result.success) return result;
  sendQueuedPush();
  revalidatePath("/parceiro", "layout");
  redirect(`/parceiro/ofertas?${result.data.approval === "pending" ? "criada=aguardando" : "criada=publicada"}`);
}

export async function updateBenefitAction(_: FormState, data: FormData): Promise<FormState> {
  const result = await updateBenefit(offersDeps(), offerOwner(await requireActor("parceiro")), fields(data, BENEFIT_FIELDS));
  if (!result.success) return result;
  sendQueuedPush();
  revalidatePath("/parceiro", "layout");
  redirect(`/parceiro/ofertas?${result.data.approval === "pending" ? "salva=aguardando" : "salva=ok"}`);
}

export async function benefitStatusAction(_: FormState, data: FormData): Promise<FormState> {
  const result = await setBenefitStatus(offersDeps(), offerOwner(await requireActor("parceiro")), fields(data, ["benefitId", "status"]));
  if (result.success) {
    sendQueuedPush();
    revalidatePath("/parceiro", "layout");
  }
  return result;
}

/** D147 — the owner cancels any use of the store within 24 h, from "Histórico". */
export async function cancelUseAsOwnerAction(_: FormState, data: FormData): Promise<FormState> {
  const result = await cancelUseAsOwner(ownerCancelDeps(), counterActor(await requireActor("parceiro")), { redemptionId: formText(data, "redemptionId"), reason: formText(data, "reason") });
  if (result.success) revalidatePath("/parceiro", "layout");
  return result;
}

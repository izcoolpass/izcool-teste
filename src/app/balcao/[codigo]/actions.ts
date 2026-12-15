"use server";

import { revalidatePath } from "next/cache";
import type { FormState } from "@/modules/identity";
import { cancelUse, closedRefusal, confirmUse, deviceRefusal, endShift, enrollWithCode, isLinkCode, linkPath, lookupMember, markOffersSeen, refuse, renewDeviceCookie, startShift } from "@/modules/counter";
import { formText } from "@/shared/kernel/form-data";
import { fail, type Result } from "@/shared/kernel/result";
import { linkSession, type LinkSession } from "./session";

/**
 * D139 — the counter actions of one link. The code arrives as a bound argument and is checked here
 * again (link active, store active, device valid); the attendant comes from the shift cookie. Hidden
 * fields are only ids.
 */

const refresh = (code: string) => revalidatePath(linkPath(code), "layout");

type WithDevice = LinkSession & { actor: NonNullable<LinkSession["actor"]> };

/** D159 — a link that does not open, or a device not released for the store, answers its own typed refusal. */
async function withDevice<T>(code: string, work: (session: WithDevice) => Promise<Result<T>>): Promise<Result<T>> {
  if (!isLinkCode(code)) return refuse({ reason: "link_unknown" });
  const session = await linkSession(code);
  if (!session.state) {
    // The store was paused (or the link rotated) mid-shift: the page now shows its own screen.
    refresh(code);
    return closedRefusal(session.opening);
  }
  if (!session.actor) {
    refresh(code);
    return refuse(deviceRefusal(session.state.device));
  }
  return work({ ...session, actor: session.actor });
}

/** A shift that ended mid-action sends the screen back to the PIN pad. */
function refreshIfEnded<T>(code: string, result: Result<T>): Result<T> {
  if (!result.success && result.error.code === "UNAUTHENTICATED") refresh(code);
  return result;
}

export async function enrollAction(code: string, _: FormState, data: FormData): Promise<FormState> {
  if (!isLinkCode(code)) return refuse({ reason: "link_unknown" });
  const { deps, opening, request } = await linkSession(code);
  const result = await enrollWithCode(deps, code, opening, { code: formText(data, "code") }, request);
  // Success, or the link stopped opening (paused store, rotated link): the page shows what comes next.
  if (result.success || !opening.state) refresh(code);
  return result;
}

export async function startShiftAction(code: string, _: FormState, data: FormData): Promise<FormState> {
  const result = await withDevice(code, async ({ deps, actor }) => {
    const opened = await startShift(deps, actor, { pin: formText(data, "pin") });
    if (opened.success) await renewDeviceCookie(deps, code);
    return opened;
  });
  if (result.success) refresh(code);
  return result;
}

export async function endShiftAction(code: string): Promise<FormState> {
  if (!isLinkCode(code)) return fail("NOT_FOUND");
  const { deps } = await linkSession(code);
  const result = await endShift(deps);
  refresh(code);
  return result;
}

export async function lookupAction(code: string, _: FormState, data: FormData): Promise<FormState> {
  return refreshIfEnded(code, await withDevice(code, ({ deps, actor }) => lookupMember(deps, actor, { input: formText(data, "input") })));
}

const CONFIRM_FIELDS = ["memberId", "benefitId", "method", "photoChecked", "purchase", "courtesy"] as const;

export async function confirmAction(code: string, _: FormState, data: FormData): Promise<FormState> {
  const raw = Object.fromEntries(CONFIRM_FIELDS.map((f) => [f, formText(data, f)]));
  return refreshIfEnded(code, await withDevice(code, ({ deps, actor }) => confirmUse(deps, actor, raw)));
}

export async function cancelAction(code: string, _: FormState, data: FormData): Promise<FormState> {
  const result = refreshIfEnded(code, await withDevice(code, ({ deps, actor }) => cancelUse(deps, actor, { redemptionId: formText(data, "redemptionId"), reason: formText(data, "reason") })));
  if (result.success) revalidatePath(`${linkPath(code)}/registros`);
  return result;
}

/** D166 — the attendant opened Parcerias: their mark in the menu goes away. */
export async function markOffersSeenAction(code: string): Promise<FormState> {
  const result = await withDevice(code, ({ deps, actor }) => markOffersSeen(deps, actor));
  if (result.success) refresh(code);
  return result;
}

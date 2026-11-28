import { fail, ok, type Result } from "@/shared/kernel/result";
import { sameOrigin, shiftLive } from "../domain/shift";
import { deviceIdOf, originOf } from "./origin";
import type { CounterActor, CounterDeps } from "./ports";

/**
 * The bytes behind a counter photo link. Everything must line up: a live shift of THIS device, a
 * link signed for this store AND this attendant that has not expired, and a database check that the
 * photo is the current approved one of a card at a school partnered with the store. Anything else
 * is NOT_FOUND, like an address that does not exist.
 */
export async function counterPhotoFile(deps: CounterDeps, actor: CounterActor, token: string): Promise<Result<{ webp: Uint8Array<ArrayBuffer> }>> {
  const link = deps.parsePhotoLink(token);
  const shift = await deps.shifts.read();
  const now = deps.now();
  if (!link || !actor.partnerId || !shift || link.expiresAt <= now) return fail("NOT_FOUND");
  if (!sameOrigin(shift.origin, originOf(actor)) || shift.partnerId !== actor.partnerId || shift.staffId !== link.staffId || link.partnerId !== actor.partnerId || !shiftLive(shift, now)) return fail("NOT_FOUND");
  if (!(await deps.store.attendant(actor.partnerId, shift.staffId, deviceIdOf(actor)))) return fail("NOT_FOUND");
  const webp = await deps.readPhoto(actor.partnerId, link.photoId);
  return webp ? ok({ webp }) : fail("NOT_FOUND");
}

import type { ShiftOrigin } from "../domain/shift";
import type { CounterActor } from "./ports";

/** What a shift of this actor must be bound to. */
export const originOf = (actor: CounterActor): ShiftOrigin => ("deviceId" in actor ? { kind: "device", id: actor.deviceId } : { kind: "account", id: actor.accountId });

/** The released device behind the actor (D139); null for the owner's own session. */
export const deviceIdOf = (actor: CounterActor): string | null => ("deviceId" in actor ? actor.deviceId : null);

/** Who a security event is about: the owner's account, or (no account exists) the device in the metadata. */
export function eventWho(actor: CounterActor): { actorAccountId: string | null; metadata?: Record<string, string> } {
  return "deviceId" in actor ? { actorAccountId: null, metadata: { device: actor.deviceId } } : { actorAccountId: actor.accountId };
}

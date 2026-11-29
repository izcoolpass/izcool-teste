import type { Actor } from "@/modules/identity";

/**
 * D134/D136 — under a guardian profile the member area speaks about the child. Returns the child's first
 * name for a guardian profile and null for the card holder, whose own copy stays as it is.
 */
export function wardFirstName(actor: Actor): string | null {
  return actor.profile.kind === "guardian" || actor.profile.kind === "dependent" ? actor.profile.firstName : null;
}

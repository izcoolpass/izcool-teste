import type { RateLimiter, SecurityEventSink } from "@/modules/security";
import type { Analytics } from "@/shared/domain/analytics";
import type { BenefitInput } from "../domain/benefit";
import type { BenefitStatus, ReviewStatus } from "../domain/types";

/** The store owner behind the active profile; `partnerId` comes from the profile, never from input. */
export interface OfferOwnerActor {
  accountId: string;
  requestIp: string | null;
  partnerId: string | null;
}
export type OfferOwner = OfferOwnerActor & { partnerId: string };

/** School staff behind the active profile; `schoolId` comes from the profile. Only the coordination moderates (0012). */
export interface ModeratorActor {
  accountId: string;
  requestIp: string | null;
  schoolId: string | null;
  isCoordinator: boolean;
}
export type Moderator = ModeratorActor & { schoolId: string };

/** What the database refused, in terms the use case turns into a message. */
export type Refusal = "monthly_cap" | "flash_in_past" | "flash_too_long" | "event_in_past" | "event_too_long" | "offer_limit_fixed" | "offer_type_fixed";
export type Refused = { refused: Refusal; cap?: number };

export interface BenefitStore {
  /** ONE transaction as the owner's session (RLS + guard trigger): insert for an ACTIVE parceria of this store, then audit. */
  create(owner: OfferOwner, input: BenefitInput & { partnershipId: string }): Promise<{ id: string; approval: ReviewStatus } | "partnership_not_found" | Refused>;
  /** The type cannot change; editing may send the offer back to review (the trigger decides). */
  update(owner: OfferOwner, benefitId: string, input: BenefitInput): Promise<{ approval: ReviewStatus } | "not_found" | Refused>;
  setStatus(owner: OfferOwner, benefitId: string, status: Exclude<BenefitStatus, "draft">): Promise<"ok" | "not_found">;
  /** ONE transaction as the moderator's session: only the decision changes; the DB stamps who and when. */
  review(moderator: Moderator, benefitId: string, decision: Exclude<ReviewStatus, "pending">, note: string | null): Promise<"ok" | "not_found" | "unchanged">;
}

export interface OffersDeps {
  benefits: BenefitStore;
  limiter: RateLimiter;
  events: SecurityEventSink;
  /** Product metrics (anonymous, no personal data). Optional so tests can omit it. */
  analytics?: Analytics;
}

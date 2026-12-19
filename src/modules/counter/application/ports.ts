import type { RateLimiter, RatePeeker, SecurityEventSink } from "@/modules/security";
import type { Analytics } from "@/shared/domain/analytics";
import type { MetricCounter } from "@/shared/domain/metrics";
import type { AudienceGroup } from "@/shared/domain/audience";
import type { ClientKind } from "@/shared/domain/client-terms";
import type { CounterTarget } from "../domain/identifier";
import type { Shift } from "../domain/shift";
import type { CourtesyReason, DenyDetail, DenyReason, MissingPhoto, OfferKind } from "../domain/verdict";
import type { Saving } from "../domain/savings";
import type { OfferTerms } from "@/modules/offers";
import type { OfferChangeFacts } from "../domain/offer-change";
import type { OfflineRefusal } from "../domain/offline";

/** The store's own session behind the active profile (the counter inside the panel). `partnerId` comes from the profile, never from input. */
export interface OwnerActor {
  accountId: string;
  requestIp: string | null;
  partnerId: string | null;
}

/** D139 — a device released on the store's counter link: no account, no Supabase session. Everything here was resolved in the database. */
export interface DeviceActor {
  deviceId: string;
  linkId: string;
  requestIp: string | null;
  partnerId: string;
  /** D159 — the store's time zone, for the clock a lock message shows. Absent = Brasília time. */
  timeZone?: string;
}

export type CounterActor = OwnerActor | DeviceActor;
/** The actor once its store is known: the shape every counter statement takes. */
export type CounterDevice = CounterActor & { partnerId: string };

export interface Attendant {
  id: string;
  name: string;
  locationId: string | null;
}

export type Method = "cpf" | "member_code";

/** A verdict on the wire: instants as ISO text, so it can cross to the browser. */
export type OfferVerdictView = { ok: true } | { ok: false; reason: DenyReason; nextAt: string | null; detail: DenyDetail | null };

/** One offer of the store as the attendant reads it, with the verdict for this card. */
export interface OfferLine {
  benefitId: string;
  title: string;
  offerType: string;
  /** "Relâmpago", "Aniversariante". */
  typeLabel: string;
  /** "20% de desconto", "Brinde". */
  discountText: string;
  /** "1 uso por dia por pessoa · Seg a Sex, das 11h às 15h". */
  rulesText: string;
  /** What this very use is worth knowing: "5º uso: desconto maior, 30%" (progressiva); null otherwise. */
  note: string | null;
  verdict: OfferVerdictView;
}

/** One card that matched the lookup, with every offer of the store at its school and the verdict for each. */
export interface LookupCard {
  memberId: string;
  /** For the day's totals only (D174); never sent to the browser. */
  schoolId: string;
  name: string;
  code: string;
  /** ISO date; the attendant reads it as a second check next to the photo (D40). */
  birthDate: string;
  kind: "student" | "employee" | "dependent";
  schoolName: string;
  /** D143: the card's school kind, so the counter says "Colaborador" for a company card. */
  clientKind: ClientKind;
  timeZone: string;
  validUntil: string | null;
  photoId: string | null;
  /** Why there is no approved photo (never the reviewer's reason); null when there is one. */
  missingPhoto: MissingPhoto | null;
  /** Every card-level reason that stops a discount, in the order they are told. Empty = the card is fine. */
  problems: DenyReason[];
  /** This visit would be the Nth at this store (previous approved uses + 1). */
  visitNumber: number;
  lastVisitAt: string | null;
  /** One administrative problem the attendant may waive once (US8.4), and the card has not used it yet. */
  courtesy: CourtesyReason | null;
  /** D183: a courtesy would cover these problems, but this person already used theirs. */
  courtesyUsed: boolean;
  /** How the school records what a use saved: the typed purchase is required in "real" mode (D15). */
  valueMode: "estimated" | "real";
  offers: OfferLine[];
}

export type LookupOutcome = { blocked: { retryAfterSeconds: number; reason: "misses" | "hourly" } } | { cards: LookupCard[] };

export interface ConfirmRequest {
  memberId: string;
  benefitId: string;
  method: Method;
  /** The attendant says they compared the face with the photo. Required whenever the card has an approved one. */
  photoChecked: boolean;
  purchaseCents: number | null;
  courtesy: boolean;
}

/** What the second step answers: the use is recorded, or the verdict flipped (the screen turns red). */
export type UseResult =
  | { approved: true; redemptionId: string; saving: Saving; duplicate: boolean; courtesy: boolean; offerType?: OfferKind }
  | { approved: false; reason: DenyReason; nextAt: string | null; detail: DenyDetail | null };

/** Or the request itself cannot be honoured. */
export type ConfirmOutcome = UseResult | { rejected: "courtesy_used" | "photo_unchecked" | "purchase_too_high" | "purchase_required" | "benefit_not_found" | "no_shift" };

export interface RecentUse {
  id: string;
  createdAt: string;
  memberCode: string | null;
  benefitTitle: string;
  savedCents: number;
  status: "approved" | "cancelled";
  courtesy: boolean;
  /** The school's time zone, for the clock the attendant reads. */
  timeZone: string | null;
  /** The attendant may still cancel it (24 hours, D13). */
  cancellable: boolean;
}

/** D166 — one offer of the store with its terms and the instants of its last changes. */
export interface BoardOffer {
  id: string;
  schoolId: string;
  schoolName: string;
  timeZone: string;
  title: string;
  description: string | null;
  /** The store's own conditions text. */
  conditions: string | null;
  terms: OfferTerms;
  facts: OfferChangeFacts;
}

export interface OfferBoardData {
  schools: { id: string; name: string; status: "active" | "paused" }[];
  offers: BoardOffer[];
  /** When this attendant last opened the page (their registration, before the first time). */
  seenAt: string | null;
}

export type CancelOutcome = "ok" | "not_found" | "too_late";

/** The two digests of one lookup. They use different HMAC domains on purpose (see `CounterDeps`). */
export interface LookupDigests {
  /** Domain `counter_input`: what the attempts log stores, for CPFs and codes alike. Never joinable to members. */
  input: string;
  /** Domain `cpf`: the members' own digest, set only for a CPF search. */
  cpf: string | null;
}

export interface CounterStore {
  /** With `deviceId` (D139/D159) only while that device is released for the store and its link and the device are valid. */
  attendantByPin(partnerId: string, pinDigest: string, deviceId: string | null): Promise<Attendant | null>;
  /**
   * The attendant, only while still active in a store that is itself active. With `deviceId` (D139) the
   * same query also checks the link, the device (not revoked, used in the last 30 days) and the enrolment,
   * and bumps the device's last use.
   */
  attendant(partnerId: string, staffId: string, deviceId: string | null): Promise<Attendant | null>;
  /** Logs the attempt (HMAC of the input only) and answers, or blocks a scan (5 misses in 15 min, 120 lookups in an hour). */
  lookup(device: CounterDevice, attendant: Attendant, target: CounterTarget, digests: LookupDigests): Promise<LookupOutcome>;
  confirm(device: CounterDevice, attendant: Attendant, request: ConfirmRequest): Promise<ConfirmOutcome>;
  cancel(device: CounterDevice, attendant: Attendant, redemptionId: string, reason: string): Promise<CancelOutcome>;
  recent(device: CounterDevice, attendant: Attendant): Promise<RecentUse[]>;
  /** D166 — every offer of THIS store; no card and no member in it. */
  offerBoard(device: CounterDevice, attendant: Attendant): Promise<OfferBoardData>;
  markOffersSeen(device: CounterDevice, attendant: Attendant): Promise<void>;
}

export interface ShiftCookie {
  read(): Promise<Shift | null>;
  write(shift: Shift): Promise<void>;
  clear(): Promise<void>;
}

export interface CounterDeps {
  store: CounterStore;
  shifts: ShiftCookie;
  /** HMAC of the store and the PIN (as when the attendant was registered). */
  pinDigest(partnerId: string, pin: string): string;
  /** HMAC of what was typed, for the attempts log only (never the raw CPF or code). Its own domain, so the log cannot be joined to members. */
  inputDigest(target: CounterTarget): string;
  /** The members' CPF digest (same HMAC domain as registration), used only to search `members.cpf_digest`. */
  cpfDigest(cpf: string): string;
  /** A 10-minute link to the photo of one card, bound to this store and attendant. */
  photoLink(photoId: string, partnerId: string, staffId: string): string;
  /** The store, the attendant and the expiry inside a photo link, or null when it is not one of ours. */
  parsePhotoLink(token: string): { photoId: string; partnerId: string; staffId: string; expiresAt: number } | null;
  readPhoto(partnerId: string, photoId: string): Promise<Uint8Array<ArrayBuffer> | null>;
  now(): number;
  /** `peek` reads the PIN budget without spending it; `hit` spends it (wrong PINs only). */
  limiter: RateLimiter & RatePeeker;
  events: SecurityEventSink;
  /** Product metrics (anonymous, no personal data). Optional so tests can omit it. */
  analytics?: Analytics;
  /** D174 — daily totals, never a person. Optional so tests can omit it. */
  metrics?: MetricCounter;
  /** D178 — tells the person and the institution about a refusal for the photo, after the answer. Optional so tests can omit it. */
  photoNotices?: { send(memberIds: string[]): void };
}

// ---------------------------------------------------------------------------------------------
// D139 — the counter link
// ---------------------------------------------------------------------------------------------

/** An ACTIVE link of an ACTIVE store, resolved from the code in the URL. */
export interface LinkContext {
  linkId: string;
  partnerId: string;
  storeName: string;
  code: string;
  /** D159 — the store's time zone (from its primary location's state). */
  timeZone: string;
}

/** D159 — a link that is still the store's current one: open, or its store is paused / not active. */
export type LinkLookup = { active: true; link: LinkContext } | { active: false; storeName: string };

/** D159 — the device row behind a cookie of this link. */
export type DeviceRowStatus = "enrolled" | "not_enrolled" | "revoked" | "expired";

/** What the browser of the request is, as far as the link is concerned. */
export interface LinkRequest {
  requestIp: string | null;
  userAgent: string | null;
}

export interface EnrollInput {
  link: LinkContext;
  /** D159 — HMAC(store + normalised STORE activation code): matched and locked INSIDE the enrolment transaction. */
  digest: string;
  /** The device of the cookie, already resolved; null when there is none. */
  deviceId: string | null;
  /** Used only when a device has to be created. */
  newTokenDigest: string;
  label: string;
  requestIp: string | null;
}

export interface LinkStore {
  /** Null for an unknown or rotated code (they look the same); the current link of a paused store answers `active: false`. */
  linkByCode(code: string): Promise<LinkLookup | null>;
  /** The device behind a cookie token of THIS link, with why it can or cannot be used; null when the token is unknown. */
  deviceByTokenDigest(linkId: string, tokenDigest: string): Promise<{ id: string; status: DeviceRowStatus } | null>;
  /**
   * D159 — ONE transaction: link and store still active, the store's activation code matched and LOCKED (a code
   * regenerated meanwhile cannot enrol), device reused or created and released for the STORE, audit.
   */
  enroll(input: EnrollInput): Promise<{ deviceId: string; created: boolean } | "wrong_code" | "gone">;
}

/** The device cookie of a link (path `/balcao/<code>`): a signed random token, nothing else. */
export interface DeviceCookie {
  /** The verified token of the one cookie the browser sent (its path already limits it to this link). */
  read(): Promise<string | null>;
  write(code: string, token: string): Promise<void>;
}

export interface LinkDeps extends CounterDeps {
  links: LinkStore;
  deviceCookie: DeviceCookie;
  newDeviceToken(): string;
  deviceTokenDigest(token: string): string;
  /** HMAC(store ‖ normalised store activation code). */
  accessCodeDigest(partnerId: string, code: string): string;
}

// ---------------------------------------------------------------------------------------------
// D156 — offline counter mode
// ---------------------------------------------------------------------------------------------

/** One card that is valid at the store right now, as the server reads it (the name is already cut to the first one). */
export interface OfflineCardRow {
  code: string;
  firstName: string;
  /** A dependent takes its holder's kind; `dependent` tells them apart for the audience (D167). */
  kind: "student" | "employee";
  dependent: boolean;
  validUntil: string | null;
  schoolId: string;
}

/** A live offer of the store that could apply offline: no personal data. */
export interface OfflineOfferRow {
  benefitId: string;
  schoolId: string;
  title: string;
  offerType: string;
  discountText: string;
  rulesText: string;
  audience: AudienceGroup[];
}

export interface OfflineData {
  cards: OfflineCardRow[];
  offers: OfflineOfferRow[];
}

/** One pending use, validated: `at` is the instant the attendant registered it. The attendant is the batch's, checked once. */
export interface OfflineUse {
  clientId: string;
  code: string;
  benefitId: string;
  at: string;
  purchaseCents: number | null;
  /** The attempts-log digest of the code (same domain as the online lookup); null when the text is not a member code. */
  inputDigest: string | null;
}

export interface OfflineItemResult {
  clientId: string;
  result: "approved" | "refused";
  reason?: OfflineRefusal;
  /** True when the receipt already existed: nothing was written this time. */
  duplicate: boolean;
  /** A refused use of a known card, for the batch's summary notification (never returned to the browser). */
  refusedCard?: { schoolId: string; code: string };
}

/** The anti-scan block of the online lookup, applied to the batch. */
export type OfflineItemOutcome = { blocked: { retryAfterSeconds: number; reason: "misses" | "hourly" } } | OfflineItemResult;

export interface OfflineStore {
  /** null when the store's offline mode is off or the store is not active. One set-based read of the eligible cards. */
  snapshotData(device: DeviceActor): Promise<OfflineData | null>;
  /** One transaction per item, idempotent by (store, client id), after the anti-scan check. `outOfWindow`: the instant is not acceptable. */
  syncItem(device: DeviceActor, attendant: Attendant, item: OfflineUse, outOfWindow: boolean): Promise<OfflineItemOutcome>;
  /** ONE summary notification for one school of the batch (inbox + push, own send row). */
  notifyRefused(device: DeviceActor, schoolId: string, count: number, body: string): Promise<void>;
  /** The `counter.offline_synced` audit row: counts only. */
  recordSync(device: DeviceActor, counts: { approved: number; refused: number; duplicates: number }): Promise<void>;
}

export interface OfflineDeps extends CounterDeps {
  offline: OfflineStore;
  /** A fresh random 32-byte key, base64url. One per snapshot. */
  newSnapshotKey(): string;
  /** base64url(HMAC-SHA256(key, code)), with the key as `newSnapshotKey` gave it. */
  hashCode(key: string, code: string): string;
  /** Server-signed proof that THIS device got a list for THIS attendant at `issuedAt`, for a shift ending at `shiftEndsAt` (ISO texts, exactly as issued). */
  signSyncToken(deviceId: string, staffId: string, issuedAt: string, shiftEndsAt: string): string;
  /** Constant-time check of a token against the device, the attendant and the instant. */
  verifySyncToken(token: string, deviceId: string, staffId: string, issuedAt: string, shiftEndsAt: string): boolean;
}

import type { CardState } from "../domain/card";
import type { MemberKind, MemberStatus, RegistrableKind } from "../domain/member";
import type { RejectionReason } from "../domain/photo";

export type PhotoState = "missing" | "pending" | "approved" | "rejected";

export interface MemberRow {
  id: string;
  kind: MemberKind;
  fullName: string;
  memberCode: string;
  /** Always masked (***.456.789-**): the full CPF never reaches the browser. */
  cpfMasked: string;
  status: MemberStatus;
  validUntil: string | null;
  activated: boolean;
  photo: PhotoState;
  /** Course · class for students, job title · department for employees, "Dependente de <holder>" for dependents. */
  detail: string | null;
}

export interface MemberKindCounts {
  all: number;
  active: number;
  activated: number;
}

export interface MemberPage {
  rows: MemberRow[];
  total: number;
  /** Counters per kind, whatever the list's filters. `schoolActive` is what the plan limit counts: never dependents (D144). */
  counts: Record<MemberKind, MemberKindCounts> & { memberLimit: number; schoolActive: number };
}

/** One line of the platform admin's member list of a school (D128). */
export interface AdminMemberRow {
  id: string;
  fullName: string;
  memberCode: string;
  kind: RegistrableKind;
  status: MemberStatus;
  /** Always masked. */
  cpfMasked: string;
  activated: boolean;
}

export interface AdminMemberPage {
  rows: AdminMemberRow[];
  total: number;
}

export interface MemberDetail extends MemberRow {
  kind: RegistrableKind;
  birthDate: string;
  email: string | null;
  /** D176: the login e-mail of the linked account, masked; the full one only through the audited reveal. `email` stays members.email. */
  loginEmailMasked: string | null;
  phone: string | null;
  createdAt: string;
  closedAt: string | null;
  enrollmentCode: string | null;
  course: string | null;
  classGroup: string | null;
  jobTitle: string | null;
  department: string | null;
  /** Set when this CPF was erased from this school before: the "returning member" notice (US3.1). */
  previouslyErasedAt: string | null;
}

/** D144: a dependent's card data; the student and employee fields are always null. */
export type DependentMemberDetail = Omit<MemberDetail, "kind"> & { kind: "dependent" };

export interface OwnPhotos {
  /** Only an active card sends a photo (D89). */
  cardActive: boolean;
  approved: { url: string | null; approvedAt: string } | null;
  pending: { url: string | null; submittedAt: string } | null;
  draft: { id: string; url: string | null; expiresAt: string } | null;
  /** The latest rejection, only while it is the newest word on the photo (no pending, newer than the approved one). */
  rejected: { reason: RejectionReason; note: string | null; at: string } | null;
}

export interface QueuedPhoto {
  id: string;
  fullName: string;
  memberCode: string;
  kind: RegistrableKind;
  /** Class group for students, job title for employees. No CPF, no birth date (D89). */
  detail: string | null;
  submittedAt: string;
  url: string | null;
  /** The approved photo still in force, shown side by side ("não é a pessoa"). */
  currentUrl: string | null;
}

/** The member's own card (US4.1). The CPF is masked; the photo is served by `/api/fotos/<id>` (D90). */
export interface MemberCardView {
  fullName: string;
  kind: RegistrableKind | "dependent";
  memberCode: string;
  cpfMasked: string;
  /** "aaaa-mm-dd"; null for employees (no expiry, D48) or open-ended enrollments. */
  validUntil: string | null;
  schoolName: string;
  /** The school colour (identity only, never an action colour). */
  brandColor: string;
  /** `/api/logos/...` (D91), or null for the initial letter. */
  schoolLogoUrl: string | null;
  /** The school's WhatsApp in E.164, when the coordination set one. */
  schoolWhatsapp: string | null;
  photoUrl: string | null;
  photoApprovedAt: string | null;
  state: CardState;
}

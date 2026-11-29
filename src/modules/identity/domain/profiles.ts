import { AREA_HOME, type Area } from "@/shared/domain/access";
import { clientTerms, memberKindWord, type ClientKind } from "@/shared/domain/client-terms";

/**
 * Profiles (D64): one account may hold several role assignments and several member cards (D49 — a
 * student at school A who works at school B). The user picks ONE active profile per session; every
 * page is guarded by the area of that profile.
 */

export const STAFF_ROLES = ["super_admin", "network_admin", "school_admin", "school_staff", "partner_owner"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];
export type MemberKind = "student" | "employee" | "dependent";
export type MemberStatus = "active" | "suspended" | "cancelled" | "graduated" | "dismissed";

export interface RoleProfile {
  kind: "role";
  id: string;
  role: StaffRole;
  schoolId: string | null;
  partnerId: string | null;
  networkId: string | null;
  scopeName: string;
  /** D143: the kind of the role's school; null for roles without a school (admin, network, store). */
  clientKind: ClientKind | null;
}

export type HolderKind = "student" | "employee";

/** D144: a dependent sees the offers of its holder's audience; any other card sees its own. */
export const isEmployeeAudience = (memberKind: MemberKind, holderKind: HolderKind | null | undefined): boolean =>
  memberKind === "employee" || (memberKind === "dependent" && holderKind === "employee");

export interface CardProfile {
  kind: "card";
  id: string;
  memberKind: MemberKind;
  /** Only for a dependent card with a login of its own (an adult): who holds it. */
  holderKind?: HolderKind | null;
  status: MemberStatus;
  schoolId: string;
  scopeName: string;
  clientKind: ClientKind;
}

/**
 * D134 — a responsável opens a student's card from their own login. `id` is the guardianship, `memberId` the
 * ward's card. The list only holds wards that are still open (active link, card active or suspended,
 * student under 18), so a guardian profile never outlives the right behind it.
 */
export interface GuardianProfile {
  kind: "guardian";
  id: string;
  memberId: string;
  schoolId: string;
  memberStatus: MemberStatus;
  firstName: string;
  scopeName: string;
  clientKind: ClientKind;
}

/**
 * D144 / D03 — the holder opens an approved MINOR dependent's card from their own login. `id` and `memberId` are the
 * dependent's member id. The list only holds minors with an approved link, a card active or suspended and an active holder.
 */
export interface DependentProfile {
  kind: "dependent";
  id: string;
  memberId: string;
  schoolId: string;
  memberStatus: MemberStatus;
  firstName: string;
  scopeName: string;
  clientKind: ClientKind;
  holderKind: HolderKind;
}

export type Profile = RoleProfile | CardProfile | GuardianProfile | DependentProfile;

/** The member card a profile opens in the member area: its own card, or the ward's. Null for staff profiles. */
export interface OpenCard {
  memberId: string;
  schoolId: string;
  memberKind: MemberKind;
  viaGuardian: boolean;
  /** Set for a dependent card: the audience of its offers follows the holder (D144). */
  holderKind?: HolderKind | null;
}

export function openCardOf(profile: Profile): OpenCard | null {
  if (profile.kind === "card") return { memberId: profile.id, schoolId: profile.schoolId, memberKind: profile.memberKind, viaGuardian: false, holderKind: profile.holderKind ?? null };
  if (profile.kind === "guardian") return { memberId: profile.memberId, schoolId: profile.schoolId, memberKind: "student", viaGuardian: true };
  if (profile.kind === "dependent") return { memberId: profile.memberId, schoolId: profile.schoolId, memberKind: "dependent", viaGuardian: true, holderKind: profile.holderKind };
  return null;
}

/**
 * D140 — the cards whose offers the member sees together: the open card plus the account's other ACTIVE card
 * profiles (other schools, D49). A guardian profile keeps only the ward's card (D134).
 */
export function catalogCardsOf(open: Profile, all: readonly Profile[]): { schoolId: string; employee: boolean }[] {
  const card = openCardOf(open);
  if (!card) return [];
  const cards = [{ id: card.memberId, schoolId: card.schoolId, employee: isEmployeeAudience(card.memberKind, card.holderKind) }];
  if (open.kind === "card") {
    for (const p of all) if (p.kind === "card" && p.status === "active" && !cards.some((c) => c.id === p.id)) cards.push({ id: p.id, schoolId: p.schoolId, employee: isEmployeeAudience(p.memberKind, p.holderKind) });
  }
  return cards.map(({ schoolId, employee }) => ({ schoolId, employee }));
}

/** Scope shown under a guardian or dependent profile: "Ana · Escola Modelo". */
export function guardianScopeName(firstName: string, schoolName: string): string {
  return `${firstName} · ${schoolName}`;
}

const ROLE_AREA: Record<StaffRole, Area> = {
  super_admin: "admin",
  network_admin: "rede",
  school_admin: "escola",
  school_staff: "escola",
  partner_owner: "parceiro",
};

export function areaOf(profile: Profile): Area {
  return profile.kind === "role" ? ROLE_AREA[profile.role] : "membro";
}

export function homeOf(profile: Profile): (typeof AREA_HOME)[Area] {
  return AREA_HOME[areaOf(profile)];
}

const KEY_PREFIX = { role: "r", card: "c", guardian: "g", dependent: "d" } as const;

/** Stable key stored (signed) in the profile cookie: "r:<assignment id>", "c:<member id>", "g:<guardianship id>" or "d:<dependent member id>". */
export function profileKey(profile: Profile): string {
  return `${KEY_PREFIX[profile.kind]}:${profile.id}`;
}

const ROLE_LABEL: Record<StaffRole, string> = {
  super_admin: "Administração",
  network_admin: "Rede de escolas",
  school_admin: "Coordenação",
  school_staff: "Secretaria",
  partner_owner: "Loja parceira",
};

/** Profile names in the switcher; school words follow the client kind (D143). */
export function profileLabel(profile: Profile): string {
  if (profile.kind === "guardian" || profile.kind === "dependent") return `Carteirinha de ${profile.firstName}`;
  const t = clientTerms(profile.clientKind);
  if (profile.kind === "role") {
    if (profile.role === "school_admin") return t.Admin;
    if (profile.role === "school_staff") return t.Staff;
    return ROLE_LABEL[profile.role];
  }
  return `Carteirinha de ${memberKindWord(t, profile.memberKind)}`;
}

export type ProfileResolution =
  | { kind: "selected"; profile: Profile }
  | { kind: "choose"; profiles: readonly Profile[] }
  | { kind: "none" };

/**
 * The session's active profile: the signed choice when it is still one of the account's live
 * profiles (a revoked assignment silently drops out), else the only profile, else ask.
 */
export function resolveActiveProfile(profiles: readonly Profile[], selectedKey: string | null): ProfileResolution {
  if (selectedKey) {
    const match = profiles.find((p) => profileKey(p) === selectedKey);
    if (match) return { kind: "selected", profile: match };
  }
  if (profiles.length === 1) return { kind: "selected", profile: profiles[0]! };
  if (profiles.length === 0) return { kind: "none" };
  return { kind: "choose", profiles };
}

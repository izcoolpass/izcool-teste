import { describe, expect, it } from "vitest";
import {
  addGuardianInput, eighteenthBirthday, firstName, hasRoomForGuardian, isUnder18, maskEmail, planLink, revokeGuardianInput, sameInbox, wardIsOpen,
} from "@/modules/guardianship/domain/guardianship";
import { areaOf, guardianScopeName, openCardOf, profileKey, profileLabel, resolveActiveProfile, type Profile } from "@/modules/identity/domain/profiles";

const MEMBER = "44444444-4444-4444-8444-444444444444";

describe("the 18th birthday ends access", () => {
  it("is birth date plus 18 years; 29 February falls on 28 February in a common year", () => {
    expect(eighteenthBirthday("2008-11-24")).toBe("2026-11-24");
    expect(eighteenthBirthday("2008-02-29")).toBe("2026-02-28");
    expect(eighteenthBirthday("2004-02-29")).toBe("2022-02-28");
  });

  it("still open the day before the birthday, closed ON the birthday and after (the school's calendar day)", () => {
    expect(isUnder18("2008-11-24", "2026-11-23")).toBe(true);
    expect(isUnder18("2008-11-24", "2026-11-24")).toBe(false);
    expect(isUnder18("2008-11-24", "2027-01-01")).toBe(false);
  });

  it("depends on the day the school is living, so a different time zone can flip the answer at the edge", () => {
    // 2026-11-24 02:00 UTC is still the 23rd in Sao Paulo and already the 24th in Lisbon.
    const instant = new Date("2026-11-24T02:00:00Z");
    const dayIn = (zone: string) => new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(instant);
    expect(isUnder18("2008-11-24", dayIn("America/Sao_Paulo"))).toBe(true);
    expect(isUnder18("2008-11-24", dayIn("Europe/Lisbon"))).toBe(false);
  });
});

describe("wardIsOpen (mirror of app_private.ward_is_open)", () => {
  const base = { linkStatus: "active", cardStatus: "active", birthDate: "2012-05-05", today: "2026-11-23" } as const;
  it("opens for an active link, an active or suspended student card and a minor", () => {
    expect(wardIsOpen(base)).toBe(true);
    expect(wardIsOpen({ ...base, cardStatus: "suspended" })).toBe(true);
  });
  it("closes when the link is invited or revoked, the card is closed, or the student is 18", () => {
    expect(wardIsOpen({ ...base, linkStatus: "invited" })).toBe(false);
    expect(wardIsOpen({ ...base, linkStatus: "revoked" })).toBe(false);
    for (const cardStatus of ["cancelled", "graduated", "dismissed"] as const) expect(wardIsOpen({ ...base, cardStatus })).toBe(false);
    expect(wardIsOpen({ ...base, birthDate: "2008-11-23" })).toBe(false);
  });
});

describe("at most two guardians", () => {
  it("has room for the first and second, never the third", () => {
    expect([0, 1, 2, 3].map(hasRoomForGuardian)).toEqual([true, true, false, false]);
  });
});

describe("planLink: access at once or an invite", () => {
  it("creates account and invite when the e-mail is unknown", () => {
    expect(planLink(null)).toEqual({ kind: "invite_new" });
  });
  it("links at once when the account is active, invites when it never accepted, refuses when suspended", () => {
    expect(planLink({ accountId: "a", status: "active" })).toEqual({ kind: "activate", accountId: "a" });
    expect(planLink({ accountId: "a", status: "invited" })).toEqual({ kind: "invite_existing", accountId: "a" });
    expect(planLink({ accountId: "a", status: "suspended" })).toEqual({ kind: "refuse" });
  });
});

describe("masking and names", () => {
  it("shows two letters and the domain", () => {
    expect(maskEmail("ana.souza@gmail.com")).toBe("an***@gmail.com");
    expect(maskEmail("a@x.com")).toBe("a***@x.com");
    expect(maskEmail("sem-arroba")).toBe("***");
  });
  it("uses the first name only", () => {
    expect(firstName("  Ana Maria Souza ")).toBe("Ana");
  });
  it("compares inboxes the D114 way", () => {
    expect(sameInbox("Pai.Silva+x@gmail.com", "paisilva@googlemail.com")).toBe(true);
    expect(sameInbox("a.b@outlook.com", "ab@outlook.com")).toBe(false);
  });
});

describe("inputs", () => {
  it("normalizes the add form and requires a relationship from the list", () => {
    const ok = addGuardianInput.safeParse({ memberId: MEMBER, fullName: "  Ana   Souza ", email: " ANA@Gmail.com ", relationship: "mother" });
    expect(ok.success && ok.data).toMatchObject({ fullName: "Ana Souza", email: "ana@gmail.com", relationship: "mother" });
    for (const bad of [{ email: "x" }, { relationship: "tio" }, { fullName: "A" }, { memberId: "1" }]) {
      expect(addGuardianInput.safeParse({ memberId: MEMBER, fullName: "Ana Souza", email: "ana@gmail.com", relationship: "father", ...bad }).success).toBe(false);
    }
  });
  it("needs a reason of at least 3 characters to remove", () => {
    expect(revokeGuardianInput.safeParse({ guardianshipId: MEMBER, reason: "ab" }).success).toBe(false);
    expect(revokeGuardianInput.safeParse({ guardianshipId: MEMBER, reason: "Pedido da família" }).success).toBe(true);
  });
});

describe("guardian profile (D64)", () => {
  const guardian: Profile = {
    kind: "guardian", id: "g1", memberId: MEMBER, schoolId: "s1", memberStatus: "active", firstName: "Ana", scopeName: guardianScopeName("Ana", "Escola Modelo"), clientKind: "school",
  };
  const staff: Profile = { kind: "role", id: "r1", role: "school_staff", schoolId: "s1", partnerId: null, networkId: null, scopeName: "Escola Modelo", clientKind: "school" };

  it("opens the member area, is keyed g:<id>, labelled with the child first name and scoped to child + school", () => {
    expect(areaOf(guardian)).toBe("membro");
    expect(profileKey(guardian)).toBe("g:g1");
    expect(profileLabel(guardian)).toBe("Carteirinha de Ana");
    expect(guardian.scopeName).toBe("Ana · Escola Modelo");
  });

  it("resolves the ward card from the profile, never from input", () => {
    expect(openCardOf(guardian)).toEqual({ memberId: MEMBER, schoolId: "s1", memberKind: "student", viaGuardian: true });
    expect(openCardOf(staff)).toBeNull();
  });

  it("is chosen with the others when an account also has staff and card profiles", () => {
    const card: Profile = { kind: "card", id: "c1", memberKind: "employee", status: "active", schoolId: "s1", scopeName: "Escola Modelo", clientKind: "school" };
    expect(resolveActiveProfile([staff, card, guardian], null).kind).toBe("choose");
    expect(resolveActiveProfile([staff, card, guardian], "g:g1")).toEqual({ kind: "selected", profile: guardian });
    expect(resolveActiveProfile([guardian], null)).toEqual({ kind: "selected", profile: guardian });
    // A link that ended simply drops out of the list: the stale cookie falls back to asking.
    expect(resolveActiveProfile([staff, card], "g:g1").kind).toBe("choose");
  });
});

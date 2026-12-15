import { audienceGroupOf } from "@/shared/domain/audience";
import { describe, expect, it } from "vitest";
import { newPasswordSchema, parseLoginIdentifier, passwordSchema } from "@/modules/identity/domain/credentials";
import { LINK_LOGIN_WINDOW_SECONDS, recentLinkLogin } from "@/modules/identity/domain/link-login";
import { areaOf, catalogCardsOf, homeOf, openCardOf, profileKey, profileLabel, resolveActiveProfile, type Profile } from "@/modules/identity/domain/profiles";

const admin: Profile = { kind: "role", id: "11111111-1111-4111-8111-111111111111", role: "school_admin", schoolId: "s1", partnerId: null, networkId: null, scopeName: "Escola A", clientKind: "school" };
const card: Profile = { kind: "card", id: "22222222-2222-4222-8222-222222222222", memberKind: "student", status: "active", schoolId: "s2", scopeName: "Escola B", clientKind: "school" };

describe("login identifier (US2.1)", () => {
  it("accepts an email (normalized) or a valid CPF with or without mask", () => {
    expect(parseLoginIdentifier("  Maria@Escola.COM ")).toEqual({ kind: "email", email: "maria@escola.com" });
    expect(parseLoginIdentifier("529.982.247-25")).toEqual({ kind: "cpf", cpf: "52998224725" });
    expect(parseLoginIdentifier("52998224725")).toEqual({ kind: "cpf", cpf: "52998224725" });
  });

  it("rejects malformed emails and invalid CPFs", () => {
    expect(parseLoginIdentifier("maria@")).toBeNull();
    expect(parseLoginIdentifier("111.111.111-11")).toBeNull();
    expect(parseLoginIdentifier("12345")).toBeNull();
  });
});

describe("password policy (mirrors Supabase Auth config)", () => {
  it("requires 10+ characters mixing letters and digits, at most 72 bytes", () => {
    expect(passwordSchema.safeParse("curta1").success).toBe(false);
    expect(passwordSchema.safeParse("somenteletras").success).toBe(false);
    expect(passwordSchema.safeParse("1234567890").success).toBe(false);
    expect(passwordSchema.safeParse("carteirinha2026").success).toBe(true);
    expect(passwordSchema.safeParse(`a1${"é".repeat(36)}`).success).toBe(false);
  });

  it("requires the confirmation to match", () => {
    const result = newPasswordSchema.safeParse({ password: "carteirinha2026", passwordConfirm: "carteirinha2025" });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["passwordConfirm"]);
  });
});

describe("recent link login (V03)", () => {
  const now = 1_800_000_000;
  it("accepts a link-based login inside the window only", () => {
    expect(recentLinkLogin([{ method: "recovery", timestamp: now - 60 }], now)).toBe(true);
    expect(recentLinkLogin([{ method: "invite", timestamp: now - LINK_LOGIN_WINDOW_SECONDS - 1 }], now)).toBe(false);
  });

  it("ignores password logins, string-form amr, future timestamps and missing claims", () => {
    expect(recentLinkLogin([{ method: "password", timestamp: now }], now)).toBe(false);
    expect(recentLinkLogin(["otp"], now)).toBe(false);
    expect(recentLinkLogin([{ method: "otp", timestamp: now + 600 }], now)).toBe(false);
    expect(recentLinkLogin(undefined, now)).toBe(false);
  });
});

describe("profiles (D49, D64)", () => {
  it("maps every profile to one area and home", () => {
    expect(areaOf(admin)).toBe("escola");
    expect(homeOf(card)).toBe("/carteirinha");
    expect(profileKey(admin)).toBe(`r:${admin.id}`);
    expect(profileKey(card)).toBe(`c:${card.id}`);
  });

  it("uses the signed choice only while it is still a live profile", () => {
    expect(resolveActiveProfile([admin, card], profileKey(card))).toEqual({ kind: "selected", profile: card });
    expect(resolveActiveProfile([admin, card], "r:revoked")).toEqual({ kind: "choose", profiles: [admin, card] });
    expect(resolveActiveProfile([admin], "c:stale")).toEqual({ kind: "selected", profile: admin });
    expect(resolveActiveProfile([], null)).toEqual({ kind: "none" });
  });
});

describe("catalog cards (D140)", () => {
  const mk = (id: string, schoolId: string, status: "active" | "cancelled", memberKind: "student" | "employee" = "student"): Profile => ({ kind: "card", id, memberKind, status, schoolId, scopeName: schoolId, clientKind: "school" });
  const a = mk("a", "s1", "active");
  const b = mk("b", "s2", "active", "employee");
  const gone = mk("c", "s3", "cancelled");

  it("a card profile brings the open card plus the other active cards, one audience per school", () => {
    expect(catalogCardsOf(a, [a, b, gone, admin])).toEqual([{ schoolId: "s1", group: "alunos" }, { schoolId: "s2", group: "funcionarios" }]);
    expect(catalogCardsOf(b, [a, b])[0]).toEqual({ schoolId: "s2", group: "funcionarios" });
  });

  it("the open card stays even when it is not active; a guardian sees only the ward's card", () => {
    expect(catalogCardsOf(gone, [a, gone])).toEqual([{ schoolId: "s3", group: "alunos" }, { schoolId: "s1", group: "alunos" }]);
    const guardian: Profile = { kind: "guardian", id: "g", memberId: "m", schoolId: "s9", scopeName: "x" } as unknown as Profile;
    expect(catalogCardsOf(guardian, [guardian, a])).toEqual([{ schoolId: "s9", group: "alunos" }]);
    expect(catalogCardsOf(admin, [admin, a])).toEqual([]);
  });
});

describe("dependent profile (D144)", () => {
  const dependent: Profile = { kind: "dependent", id: "dd", memberId: "dd", schoolId: "s9", memberStatus: "active", firstName: "Ana", scopeName: "Ana · Escola", clientKind: "school", holderKind: "student" };

  it("opens the dependent's own card in the member area, keyed d:<member id>, named by first name", () => {
    expect(openCardOf(dependent)).toEqual({ memberId: "dd", schoolId: "s9", memberKind: "dependent", viaGuardian: true, holderKind: "student" });
    expect(areaOf(dependent)).toBe("membro");
    expect(profileKey(dependent)).toBe("d:dd");
    expect(profileLabel(dependent)).toBe("Carteirinha de Ana");
    expect(resolveActiveProfile([card, dependent], "d:dd")).toEqual({ kind: "selected", profile: dependent });
  });

  it("keeps only the dependent's card in the catalog, like a guardian ward", () => {
    expect(catalogCardsOf(dependent, [dependent, card])).toEqual([{ schoolId: "s9", group: "dependentes_alunos" }]);
  });

  it("the offer audience follows the holder: a student's dependent sees alunos, an employee's sees funcionarios", () => {
    expect(audienceGroupOf("dependent", "employee")).toBe("dependentes_funcionarios");
    expect(audienceGroupOf("dependent", "student")).toBe("dependentes_alunos");
    expect(audienceGroupOf("dependent", null)).toBe("dependentes_alunos");
    expect(audienceGroupOf("employee", null)).toBe("funcionarios");
    expect(audienceGroupOf("student", "employee")).toBe("alunos");
    const ofEmployee: Profile = { ...dependent, holderKind: "employee" } as Profile;
    expect(catalogCardsOf(ofEmployee, [ofEmployee])).toEqual([{ schoolId: "s9", group: "dependentes_funcionarios" }]);
    const adult: Profile = { kind: "card", id: "ad", memberKind: "dependent", holderKind: "employee", status: "active", schoolId: "s8", scopeName: "x", clientKind: "school" };
    expect(catalogCardsOf(adult, [adult])).toEqual([{ schoolId: "s8", group: "dependentes_funcionarios" }]);
  });
});

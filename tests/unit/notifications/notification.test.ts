import { describe, expect, it } from "vitest";
import { audienceLabel, internalLink, markReadInput, noticeInput, pageOf } from "@/modules/notifications/domain/notification";
import { clientTerms } from "@/shared/domain/client-terms";

describe("noticeInput", () => {
  it("trims and accepts the limits", () => {
    expect(noticeInput.safeParse({ title: "  Oi  ", body: "ab", audience: "all" }).data).toEqual({ title: "Oi", body: "ab", audience: "all", push: false });
    expect(noticeInput.safeParse({ title: "x".repeat(120), body: "y".repeat(500), audience: "students" }).success).toBe(true);
  });
  it("refuses short or long text and an unknown audience", () => {
    expect(noticeInput.safeParse({ title: "a", body: "ab", audience: "all" }).success).toBe(false);
    expect(noticeInput.safeParse({ title: "ab", body: "y".repeat(501), audience: "all" }).success).toBe(false);
    expect(noticeInput.safeParse({ title: "ab", body: "ab", audience: "everyone" }).success).toBe(false);
  });
});

describe("helpers", () => {
  it("words the audience by client kind", () => {
    expect(audienceLabel("employees", clientTerms("school"))).toBe("Funcionários");
    expect(audienceLabel("students", clientTerms("company"))).toBe("Colaboradores");
  });
  it("pageOf falls back to 1", () => {
    expect([pageOf(undefined), pageOf("3"), pageOf("0"), pageOf("x"), pageOf(["2", "5"])]).toEqual([1, 3, 1, 1, 2]);
  });
  it("internalLink refuses anything but an internal path", () => {
    expect(internalLink("/carteirinha/foto")).toBe("/carteirinha/foto");
    expect(internalLink("https://evil.example")).toBeNull();
    expect(internalLink("//evil.example")).toBeNull();
    expect(internalLink(null)).toBeNull();
  });
  it("markReadInput takes one uuid or none", () => {
    expect(markReadInput.safeParse({}).success).toBe(true);
    expect(markReadInput.safeParse({ id: "nope" }).success).toBe(false);
  });
});

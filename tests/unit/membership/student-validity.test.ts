import { describe, expect, it } from "vitest";
import { defaultStudentValidUntil, memberInput, suggestedStudentValidity } from "@/modules/membership/domain/member";

const TODAY = "2026-11-23";
const student = (over: Record<string, string> = {}) => ({ kind: "student", fullName: "Ana Souza", cpf: "529.982.247-25", birthDate: "05/03/2008", email: "", phone: "", enrollmentCode: "", course: "", classGroup: "", validUntil: "31/12/2026", ...over });

describe("student validity (D138)", () => {
  it("the end of the school year is suggested: 31/12, or next year's once today is past it", () => {
    expect(defaultStudentValidUntil("2026-11-23")).toBe("2026-12-31");
    expect(defaultStudentValidUntil("2026-01-02")).toBe("2026-12-31");
    expect(defaultStudentValidUntil("2026-12-31")).toBe("2027-12-31");
    expect(suggestedStudentValidity(new Date("2026-11-23T15:00:00Z"))).toBe("31/12/2026");
    // 02:00 UTC on 1 Jan is still 31 Dec in São Paulo, which is already past the school year's last day.
    expect(suggestedStudentValidity(new Date("2027-01-01T02:00:00Z"))).toBe("31/12/2027");
  });

  it("registering a student requires the validity; an employee never has one", () => {
    expect(memberInput(TODAY).safeParse(student({ validUntil: "" })).success).toBe(false);
    const issue = memberInput(TODAY).safeParse(student({ validUntil: "" }));
    expect(!issue.success && issue.error.issues.map((i) => i.path.join("."))).toContain("validUntil");
    expect(memberInput(TODAY).safeParse(student()).success).toBe(true);
    expect(memberInput(TODAY).safeParse({ kind: "employee", fullName: "Caio Lima", cpf: "529.982.247-25", birthDate: "05/03/1990", email: "", phone: "", jobTitle: "", department: "" }).success).toBe(true);
  });

  it("the CSV reads the validity as optional, and still refuses a bad or past date", () => {
    const csv = memberInput(TODAY, { validUntilRequired: false });
    expect(csv.safeParse(student({ validUntil: "" })).success).toBe(true);
    expect(csv.safeParse(student({ validUntil: "01/01/2020" })).success).toBe(false);
  });
});

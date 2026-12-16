import { describe, expect, it } from "vitest";
import { adminMembersQuery } from "@/modules/membership/domain/member";
import { listSchoolsQuery } from "@/modules/tenancy/domain/school";

describe("URL of the admin lists (D168)", () => {
  it("institutions: name order by default, the largest first when sorted by members", () => {
    expect(listSchoolsQuery.parse({})).toEqual({ q: "", status: "", page: 1, tipo: "", rede: "", ordem: "nome", sentido: "asc" });
    expect(listSchoolsQuery.parse({ ordem: "membros" }).sentido).toBe("desc");
    expect(listSchoolsQuery.parse({ ordem: "membros", sentido: "asc" }).sentido).toBe("asc");
  });

  it("institutions: unknown values fall back instead of failing", () => {
    expect(listSchoolsQuery.parse({ tipo: "x", rede: "1; drop", ordem: "name", sentido: ["asc"] })).toMatchObject({ tipo: "", rede: "", ordem: "nome", sentido: "asc" });
  });

  it("members: 25 per page unless 50 or 100 is chosen", () => {
    expect(adminMembersQuery.parse({}).por).toBe(25);
    expect(adminMembersQuery.parse({ por: "100" }).por).toBe(100);
    expect(adminMembersQuery.parse({ por: "100000" }).por).toBe(25);
  });
});

import { describe, expect, it } from "vitest";
import { clientTerms, memberKindWord } from "@/shared/domain/client-terms";

describe("client terms (D143)", () => {
  it("a school keeps its words", () => {
    const t = clientTerms("school");
    expect([t.Org, t.students, t.employees, t.theAdmin, t.adminPerson]).toEqual(["Escola", "alunos", "funcionários", "a coordenação", "coordenador"]);
  });

  it("a company says colaboradores for students and employees, and RH for the coordination", () => {
    const t = clientTerms("company");
    expect([t.Org, t.students, t.employees, t.theAdmin, t.ofAdmin, t.AdminPerson]).toEqual(["Empresa", "colaboradores", "colaboradores", "o RH", "do RH", "Gestor de RH"]);
    expect(memberKindWord(t, "student")).toBe("colaborador");
    expect(memberKindWord(t, "dependent")).toBe("dependente");
  });

  it("a missing kind reads as a school", () => {
    expect(clientTerms(null).org).toBe("escola");
    expect(clientTerms(undefined).org).toBe("escola");
  });
});

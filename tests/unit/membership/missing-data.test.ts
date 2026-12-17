import { describe, expect, it } from "vitest";
import { missingLinkData, missingLinkDataMessage } from "@/modules/membership/domain/missing-data";

const none = { enrollmentCode: null, course: null, classGroup: null, jobTitle: null, department: null };

describe("missingLinkData", () => {
  it("lists the empty student fields; blank strings count as empty", () => {
    expect(missingLinkData({ ...none, kind: "student" })).toEqual(["número de matrícula", "curso", "turma"]);
    expect(missingLinkData({ ...none, kind: "student", enrollmentCode: "  ", course: "Direito", classGroup: "" })).toEqual(["número de matrícula", "turma"]);
    expect(missingLinkData({ ...none, kind: "student", enrollmentCode: "1", course: "Direito", classGroup: "1A" })).toEqual([]);
  });
  it("lists the empty employee fields and ignores the student ones", () => {
    expect(missingLinkData({ ...none, kind: "employee" })).toEqual(["cargo", "setor"]);
    expect(missingLinkData({ ...none, kind: "employee", jobTitle: "Porteiro" })).toEqual(["setor"]);
  });
  it("joins the labels in Portuguese", () => {
    expect(missingLinkDataMessage(["curso", "turma"])).toBe("Falta preencher: curso e turma. Não é obrigatório, mas ajuda a agrupar os membros e a encontrar cada um nas listas.");
    expect(missingLinkDataMessage(["a", "b", "c"])).toContain("a, b e c.");
    expect(missingLinkDataMessage(["cargo"])).toContain("Falta preencher: cargo.");
  });
});

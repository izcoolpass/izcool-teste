import type { RegistrableKind } from "./member";

const present = (v: string | null | undefined) => (v ?? "").trim() !== "";

/** D176: the optional bond fields still empty, as labels (blank counts as empty). Dependents have none. */
export function missingLinkData(m: { kind: RegistrableKind; enrollmentCode: string | null; course: string | null; classGroup: string | null; jobTitle: string | null; department: string | null }): string[] {
  const fields: Array<[string, string | null]> =
    m.kind === "student"
      ? [["número de matrícula", m.enrollmentCode], ["curso", m.course], ["turma", m.classGroup]]
      : [["cargo", m.jobTitle], ["setor", m.department]];
  return fields.filter(([, v]) => !present(v)).map(([label]) => label);
}

/** "a", "a e b", "a, b e c". */
const joinPt = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} e ${items[items.length - 1]}`);

export function missingLinkDataMessage(missing: string[]): string {
  return `Falta preencher: ${joinPt(missing)}. Não é obrigatório, mas ajuda a agrupar os membros e a encontrar cada um nas listas.`;
}

import { clientTerms, type ClientKind } from "./client-terms";

/** D167 — who an offer is for: any combination of these four groups. Values mirror the CHECK on app.benefits.audiences. */
export const AUDIENCE_GROUPS = ["alunos", "funcionarios", "dependentes_alunos", "dependentes_funcionarios"] as const;
export type AudienceGroup = (typeof AUDIENCE_GROUPS)[number];

/** The group of one card. A dependent follows the holder (D144); an unknown holder is the safe side, a student's. */
export function audienceGroupOf(kind: "student" | "employee" | "dependent", holderKind: "student" | "employee" | null | undefined): AudienceGroup {
  if (kind === "dependent") return holderKind === "employee" ? "dependentes_funcionarios" : "dependentes_alunos";
  return kind === "employee" ? "funcionarios" : "alunos";
}

/** "Alunos, funcionários e dependentes", "Dependentes de alunos", "Colaboradores". Dependents of both kinds read as one word. */
export function audienceLabel(groups: readonly AudienceGroup[], kind: ClientKind = "school"): string {
  const has = (g: AudienceGroup) => groups.includes(g);
  const parts: string[] = [];
  if (kind === "company") {
    if (has("alunos") || has("funcionarios")) parts.push(clientTerms("company").students);
    if (has("dependentes_alunos") || has("dependentes_funcionarios")) parts.push("dependentes");
  } else {
    if (has("alunos")) parts.push("alunos");
    if (has("funcionarios")) parts.push("funcionários");
    const both = has("dependentes_alunos") && has("dependentes_funcionarios");
    if (both) parts.push("dependentes");
    else if (has("dependentes_alunos")) parts.push(has("alunos") && !has("funcionarios") ? "dependentes" : "dependentes de alunos");
    else if (has("dependentes_funcionarios")) parts.push(has("funcionarios") && !has("alunos") ? "dependentes" : "dependentes de funcionários");
  }
  const text = parts.length <= 1 ? (parts[0] ?? "Ninguém") : `${parts.slice(0, -1).join(", ")} e ${parts.at(-1)}`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** One checkbox of the offer form and the groups it turns on and off together. */
export interface AudienceChoice {
  id: string;
  label: string;
  groups: readonly AudienceGroup[];
}

/**
 * The checkboxes an institution has: a company has one kind of person, and the dependents' boxes exist
 * only where dependents are on. Where they are off, dependents follow the holder's box, so turning them
 * on later changes nothing by surprise.
 */
export function audienceChoices(kind: ClientKind, dependents: boolean): AudienceChoice[] {
  if (kind === "company") {
    const people = clientTerms("company").students;
    const label = people.charAt(0).toUpperCase() + people.slice(1);
    return dependents
      ? [{ id: "people", label, groups: ["alunos", "funcionarios"] }, { id: "dependents", label: `Dependentes de ${people}`, groups: ["dependentes_alunos", "dependentes_funcionarios"] }]
      : [{ id: "people", label, groups: AUDIENCE_GROUPS }];
  }
  return dependents
    ? [
        { id: "students", label: "Alunos", groups: ["alunos"] },
        { id: "employees", label: "Funcionários", groups: ["funcionarios"] },
        { id: "student-dependents", label: "Dependentes de alunos", groups: ["dependentes_alunos"] },
        { id: "employee-dependents", label: "Dependentes de funcionários", groups: ["dependentes_funcionarios"] },
      ]
    : [
        { id: "students", label: "Alunos", groups: ["alunos", "dependentes_alunos"] },
        { id: "employees", label: "Funcionários", groups: ["funcionarios", "dependentes_funcionarios"] },
      ];
}

/** Ticks or unticks one box; the result keeps the canonical order, so the same choice is always the same value. */
export function toggleAudience(groups: readonly AudienceGroup[], choice: AudienceChoice, on: boolean): AudienceGroup[] {
  return AUDIENCE_GROUPS.filter((g) => (choice.groups.includes(g) ? on : groups.includes(g)));
}

import type { Metadata, Route } from "next";
import { requireActor } from "@/modules/identity";
import type { RegistrableKind } from "@/modules/membership";
import { clientTerms, type ClientTerms } from "@/shared/domain/client-terms";

/** Route base of the two registries a school keeps (Stitch 10 and 14). */
export const MEMBER_BASE: Record<RegistrableKind, Route> = { student: "/escola/alunos" as Route, employee: "/escola/funcionarios" as Route };

export interface MemberAreaCopy { base: Route; title: string; singular: string; newLabel: string; search: string; searchHint: string; detailHeader: string }

/** The pt-BR copy of one registry, in the words of the client's kind (D143). */
export function memberArea(kind: RegistrableKind, t: ClientTerms): MemberAreaCopy {
  const student = kind === "student";
  const singular = student ? t.student : t.employee;
  return {
    base: MEMBER_BASE[kind],
    title: student ? t.Students : t.Employees,
    singular,
    newLabel: `Cadastrar ${singular}`,
    search: "Buscar",
    searchHint: student ? "Nome, carteirinha, curso, turma ou CPF" : "Nome, carteirinha, cargo, setor ou CPF",
    detailHeader: student ? "Curso · turma" : "Cargo · setor",
  };
}

/** The tab title of a registry page, from the active profile's client kind. */
export function memberMetadata(kind: RegistrableKind, title: (copy: MemberAreaCopy) => string): () => Promise<Metadata> {
  return async () => {
    const actor = await requireActor("escola");
    return { title: title(memberArea(kind, clientTerms(actor.profile.clientKind))) };
  };
}

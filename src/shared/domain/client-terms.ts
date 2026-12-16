/**
 * D143 — the words a screen uses for a client of each kind. Only the words change: routes (`/instituicao`), code
 * and data stay the same. In a company, students and employees are both "colaboradores" and the
 * coordination is the "RH". The admin and the site, which see every kind together, say "instituição".
 */
export const CLIENT_KINDS = ["school", "company"] as const;
export type ClientKind = (typeof CLIENT_KINDS)[number];

export const CLIENT_KIND_LABEL: Record<ClientKind, string> = { school: "Escola", company: "Empresa" };

export interface ClientTerms {
  kind: ClientKind;
  /** escola · empresa (both feminine: "a", "da", "na" work for either). */
  org: string;
  Org: string;
  orgs: string;
  Orgs: string;
  /** aluno · colaborador (both masculine). */
  student: string;
  Student: string;
  students: string;
  Students: string;
  /** funcionário · colaborador. */
  employee: string;
  Employee: string;
  employees: string;
  Employees: string;
  /** coordenação · RH, with the article: "a coordenação" · "o RH", "da coordenação" · "do RH". */
  admin: string;
  Admin: string;
  theAdmin: string;
  ofAdmin: string;
  /** coordenador · gestor de RH. */
  adminPerson: string;
  AdminPerson: string;
  /** secretaria · equipe do RH (the school_staff role). */
  staff: string;
  Staff: string;
}

const TERMS: Record<ClientKind, ClientTerms> = {
  school: {
    kind: "school",
    org: "escola", Org: "Escola", orgs: "escolas", Orgs: "Escolas",
    student: "aluno", Student: "Aluno", students: "alunos", Students: "Alunos",
    employee: "funcionário", Employee: "Funcionário", employees: "funcionários", Employees: "Funcionários",
    admin: "coordenação", Admin: "Coordenação", theAdmin: "a coordenação", ofAdmin: "da coordenação",
    adminPerson: "coordenador", AdminPerson: "Coordenador",
    staff: "secretaria", Staff: "Secretaria",
  },
  company: {
    kind: "company",
    org: "empresa", Org: "Empresa", orgs: "empresas", Orgs: "Empresas",
    student: "colaborador", Student: "Colaborador", students: "colaboradores", Students: "Colaboradores",
    employee: "colaborador", Employee: "Colaborador", employees: "colaboradores", Employees: "Colaboradores",
    admin: "RH", Admin: "RH", theAdmin: "o RH", ofAdmin: "do RH",
    adminPerson: "gestor de RH", AdminPerson: "Gestor de RH",
    staff: "equipe do RH", Staff: "Equipe do RH",
  },
};

/** Unknown or missing kind reads as a school, which every client was before D143. */
export function clientTerms(kind: ClientKind | null | undefined): ClientTerms {
  return TERMS[kind ?? "school"] ?? TERMS.school;
}

/** The word for one member kind: aluno, funcionário or dependente (colaborador in a company). */
export function memberKindWord(terms: ClientTerms, memberKind: "student" | "employee" | "dependent"): string {
  return memberKind === "student" ? terms.student : memberKind === "employee" ? terms.employee : "dependente";
}

/** Screens that see every kind of client together (admin, site, a store with several partners). */
export const INSTITUTION = { one: "instituição", One: "Instituição", many: "instituições", Many: "Instituições" } as const;

import type { Route } from "next";
import { REGISTRABLE_KINDS, type RegistrableKind } from "@/modules/membership";
import type { ClientKind, ClientTerms } from "@/shared/domain/client-terms";

/** D171 — one registry for every member, in a school or a company. */
export const MEMBERS_HREF = "/instituicao/membros" as Route;

/** "Membros" in a school; in a company everyone registered is a "colaborador". */
export const membersTitle = (t: ClientTerms) => (t.kind === "company" ? t.Employees : "Membros");

export interface MemberAreaCopy { title: string; singular: string; newLabel: string }

/** The pt-BR copy of one registrable kind, in the words of the client's kind (D143). */
export function memberArea(kind: RegistrableKind, t: ClientTerms): MemberAreaCopy {
  const singular = kind === "student" ? t.student : t.employee;
  return { title: kind === "student" ? t.Students : t.Employees, singular, newLabel: `Cadastrar ${singular}` };
}

/** Which kind a register/import page is for: a company has one; a school picks it in `?tipo=` (null = not picked yet). */
export function kindToRegister(tipo: string | string[] | undefined, clientKind: ClientKind | null | undefined): RegistrableKind | null {
  if (clientKind === "company") return "employee";
  return REGISTRABLE_KINDS.find((k) => k === tipo) ?? null;
}

import type { Metadata } from "next";
import { ImportMembersPage } from "../../_membros/import-page";

/** A 5,000-row apply takes several seconds (one transaction, plan-cap trigger per row). */
export const maxDuration = 60;

export const metadata: Metadata = { title: "Importar planilha" };

export default async function Page({ searchParams }: PageProps<"/instituicao/membros/importar">) {
  return <ImportMembersPage tipo={(await searchParams).tipo} />;
}

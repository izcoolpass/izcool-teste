import type { Metadata } from "next";
import { NewMemberPage } from "../../_membros/new-page";

export const metadata: Metadata = { title: "Novo cadastro" };

export default async function Page({ searchParams }: PageProps<"/instituicao/membros/novo">) {
  return <NewMemberPage tipo={(await searchParams).tipo} />;
}

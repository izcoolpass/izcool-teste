import type { Metadata } from "next";
import { EditMemberPage } from "../../../_membros/edit-page";

export const metadata: Metadata = { title: "Editar cadastro" };

export default function Page({ params }: PageProps<"/instituicao/membros/[id]/editar">) {
  return <EditMemberPage params={params} />;
}

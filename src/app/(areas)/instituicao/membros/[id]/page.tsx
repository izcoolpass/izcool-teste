import type { Metadata } from "next";
import { MemberDetailPage } from "../../_membros/detail-page";

export const metadata: Metadata = { title: "Cadastro" };

export default function Page({ params, searchParams }: PageProps<"/instituicao/membros/[id]">) {
  return <MemberDetailPage params={params} searchParams={searchParams} />;
}

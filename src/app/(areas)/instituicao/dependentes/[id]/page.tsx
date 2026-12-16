import type { Metadata } from "next";
import { DependentDetailPage } from "../../_membros/dependent-detail-page";

export const metadata: Metadata = { title: "Dependente" };

export default function Page({ params }: PageProps<"/instituicao/dependentes/[id]">) {
  return <DependentDetailPage params={params} />;
}

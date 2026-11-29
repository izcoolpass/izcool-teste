import { memberMetadata } from "../../_membros/copy";
import { MemberDetailPage } from "../../_membros/detail-page";

export const generateMetadata = memberMetadata("student", (c) => c.singular.charAt(0).toUpperCase() + c.singular.slice(1));

export default function Page({ params, searchParams }: PageProps<"/escola/alunos/[id]">) {
  return <MemberDetailPage kind="student" params={params} searchParams={searchParams} />;
}

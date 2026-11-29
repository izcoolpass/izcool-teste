import { memberMetadata } from "../../_membros/copy";
import { MemberDetailPage } from "../../_membros/detail-page";

export const generateMetadata = memberMetadata("employee", (c) => c.singular.charAt(0).toUpperCase() + c.singular.slice(1));

export default function Page({ params, searchParams }: PageProps<"/escola/funcionarios/[id]">) {
  return <MemberDetailPage kind="employee" params={params} searchParams={searchParams} />;
}

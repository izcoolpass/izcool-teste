import { memberMetadata } from "../../../_membros/copy";
import { EditMemberPage } from "../../../_membros/edit-page";

export const generateMetadata = memberMetadata("employee", (c) => `Editar ${c.singular}`);

export default function Page({ params }: PageProps<"/escola/funcionarios/[id]/editar">) {
  return <EditMemberPage kind="employee" params={params} />;
}

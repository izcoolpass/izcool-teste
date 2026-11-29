import { memberMetadata } from "../../../_membros/copy";
import { EditMemberPage } from "../../../_membros/edit-page";

export const generateMetadata = memberMetadata("student", (c) => `Editar ${c.singular}`);

export default function Page({ params }: PageProps<"/escola/alunos/[id]/editar">) {
  return <EditMemberPage kind="student" params={params} />;
}

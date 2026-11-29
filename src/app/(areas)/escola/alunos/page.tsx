import { memberMetadata } from "../_membros/copy";
import { MembersListPage } from "../_membros/list-page";

export const generateMetadata = memberMetadata("student", (c) => c.title);

export default function Page({ searchParams }: PageProps<"/escola/alunos">) {
  return <MembersListPage kind="student" searchParams={searchParams} />;
}

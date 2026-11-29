import { memberMetadata } from "../_membros/copy";
import { MembersListPage } from "../_membros/list-page";

export const generateMetadata = memberMetadata("employee", (c) => c.title);

export default function Page({ searchParams }: PageProps<"/escola/funcionarios">) {
  return <MembersListPage kind="employee" searchParams={searchParams} />;
}

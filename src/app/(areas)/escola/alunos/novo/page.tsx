import { memberMetadata } from "../../_membros/copy";
import { NewMemberPage } from "../../_membros/new-page";

export const generateMetadata = memberMetadata("student", (c) => `Novo ${c.singular}`);

export default function Page() {
  return <NewMemberPage kind="student" />;
}

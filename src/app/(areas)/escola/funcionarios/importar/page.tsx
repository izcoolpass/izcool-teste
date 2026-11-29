import { memberMetadata } from "../../_membros/copy";
import { ImportMembersPage } from "../../_membros/import-page";

/** A 5,000-row apply takes several seconds (one transaction, plan-cap trigger per row). */
export const maxDuration = 60;

export const generateMetadata = memberMetadata("employee", (c) => `Importar ${c.title.toLowerCase()}`);

export default function Page() {
  return <ImportMembersPage kind="employee" />;
}

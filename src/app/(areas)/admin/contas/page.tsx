import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireActor } from "@/modules/identity";
import { AccountList, AccountSearch, echoable, listAccounts, parseAccountListQuery, supportActor, supportDeps } from "@/modules/support";
import { Alert } from "@/shared/ui/alert";
import { PageHeader } from "@/shared/ui/navigation";
import { searchAccountsAction } from "./actions";

export const metadata: Metadata = { title: "Contas" };

/** D117 — every account, newest first and paginated; the search box filters that list. Super admin only. */
export default async function AccountsPage({ searchParams }: PageProps<"/admin/contas">) {
  const actor = supportActor(await requireActor("admin"));
  if (!actor.isSuperAdmin) notFound();
  const params = await searchParams;
  const query = parseAccountListQuery(params);
  const result = await listAccounts(supportDeps(), actor, query);
  if (!result.success) notFound();
  // A CPF typed straight into the address bar still filters, but is never printed back.
  const shown = echoable(query.q);

  return (
    <div className="flex flex-col gap-6">
      {params["modo-suporte"] === "terminou" ? <Alert tone="info" title="O modo suporte terminou.">Abra &quot;Ver como esta pessoa&quot; de novo se precisar continuar.</Alert> : null}
      <PageHeader title="Contas" description="Todas as contas, da mais recente para a mais antiga. Busque para ajudar com senha, e-mail ou acesso. Cada ação fica registrada na auditoria." />
      <AccountSearch action={searchAccountsAction} q={shown}>
        <AccountList data={result.data} q={shown} />
      </AccountSearch>
    </div>
  );
}

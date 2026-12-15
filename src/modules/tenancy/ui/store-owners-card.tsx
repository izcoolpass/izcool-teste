import type { Route } from "next";
import Link from "next/link";
import { Badge } from "@/shared/ui/badge";
import { Card, CardHeader } from "@/shared/ui/card";
import type { FormState } from "@/shared/ui/form-status";
import type { StoreOwnerRow } from "../infrastructure/manager-sql";
import { AddManagerDialog } from "./network-dialogs";

const STATUS = { active: { tone: "success", label: "Conta ativa" }, invited: { tone: "warning", label: "Convite pendente" }, suspended: { tone: "danger", label: "Conta suspensa" } } as const;

/** D165 — who answers for the store, and the way to add another person. Resending an invite lives on the account's page. */
export function StoreOwnersCard({ partnerId, owners, action }: { partnerId: string; owners: readonly StoreOwnerRow[]; action: (state: FormState, data: FormData) => Promise<FormState> }) {
  return (
    <Card aria-labelledby="responsaveis">
      <CardHeader id="responsaveis" title="Responsáveis pela loja" description="Cada pessoa entra com o próprio e-mail e tem o mesmo acesso ao painel da loja." action={<AddManagerDialog scope="partner" scopeId={partnerId} title="Adicionar responsável" action={action} />} />
      {owners.length === 0 ? <p className="mt-3 text-body-md text-muted-foreground">Ninguém responde por esta loja. Adicione uma pessoa antes de reativar a loja.</p> : null}
      <ul className="mt-3 flex flex-col divide-y divide-border">
        {owners.map((o) => (
          <li key={o.accountId} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <Link href={`/admin/contas/${o.accountId}` as Route} className="font-semibold text-foreground no-underline hover:underline">{o.fullName}</Link>
              <p className="truncate text-body-md text-muted-foreground">{o.email}</p>
            </div>
            <Badge tone={STATUS[o.accountStatus].tone}>{STATUS[o.accountStatus].label}</Badge>
          </li>
        ))}
      </ul>
    </Card>
  );
}

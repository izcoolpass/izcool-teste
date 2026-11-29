import type { Metadata } from "next";
import { requireActor } from "@/modules/identity";
import { clientTerms } from "@/shared/domain/client-terms";
import { CHANGE_FIELD_LABEL, ChangeRequestForm, ChangeRequestStatusBadge, memberSelf, ownChangeRequests } from "@/modules/membership";
import { Alert } from "@/shared/ui/alert";
import { Card, CardHeader } from "@/shared/ui/card";
import { formatDateTimeShort } from "@/shared/ui/format";
import { PageHeader } from "@/shared/ui/navigation";
import { requestChangeAction } from "../actions";
import { wardFirstName } from "../_copy";

export const metadata: Metadata = { title: "Corrigir meus dados" };

/** US3.4 — ask the school to correct the name or CPF of the active card, and follow the answer. */
export default async function MyDataPage() {
  const actor = await requireActor("membro");
  const { memberId } = memberSelf(actor);
  const child = wardFirstName(actor);
  const t = clientTerms(actor.profile.clientKind);
  const requests = memberId ? await ownChangeRequests({ accountId: actor.accountId }, memberId) : [];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={child ? `Corrigir os dados de ${child}` : "Corrigir meus dados"}
        description={
          child
            ? `Nome, CPF ou data de nascimento de ${child} errados na carteirinha? Peça a correção: a ${t.org} confere e responde por aqui.`
            : `Nome, CPF ou data de nascimento errados na carteirinha? Peça a correção: a ${t.org} confere e responde por aqui.`
        }
      />
      {actor.profile.kind === "dependent" ? (
        <Alert tone="info" title="A correção é feita pela instituição">
          Para corrigir o nome, o CPF ou a data de nascimento de {child}, fale com a {t.staff}.
        </Alert>
      ) : (
        <Card>
          <ChangeRequestForm action={requestChangeAction} org={t.org} />
        </Card>
      )}
      {requests.length > 0 ? (
        <Card aria-labelledby="pedidos">
          <CardHeader id="pedidos" title="Seus pedidos" />
          <ul className="mt-3 flex flex-col divide-y divide-border">
            {requests.map((r) => (
              <li key={r.id} className="flex flex-col gap-1 py-3">
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">
                    {CHANGE_FIELD_LABEL[r.field]}: {r.requested}
                  </span>
                  <ChangeRequestStatusBadge status={r.status} />
                </span>
                <span className="tabular text-label-sm text-muted-foreground">Pedido em {formatDateTimeShort(r.createdAt)}</span>
                {r.status === "rejected" && r.reason ? <span className="text-body-md">Resposta da {t.org}: {r.reason}</span> : null}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}

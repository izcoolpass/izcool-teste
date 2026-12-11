import { Store } from "lucide-react";
import type { ClientKind } from "@/shared/domain/client-terms";
import { Card, CardHeader } from "@/shared/ui/card";
import { EmptyState } from "@/shared/ui/feedback";
import { formatInteger } from "@/shared/ui/format";
import type { FormState } from "@/shared/ui/form-status";
import type { SchoolPartnershipView } from "../application/read-models";
import { PartnershipActions } from "./partnership-actions";
import { PartnershipBadge } from "./partnership-badge";
import { StatusNote } from "./partnership-status-note";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** The school's parcerias: who serves its members, with the coordination's actions. */
export function SchoolPartnerList({ partnerships, action, canManage, clientKind }: { partnerships: readonly SchoolPartnershipView[]; action: Action; canManage: boolean; clientKind: ClientKind | null }) {
  return (
    <Card aria-labelledby="parcerias">
      <CardHeader id="parcerias" title="Lojas parceiras" description="Só a parceria ativa deixa os membros usarem os benefícios da loja." />
      {partnerships.length === 0 ? (
        <EmptyState icon={<Store />} title="Nenhuma loja parceira ainda" reason="Convide a primeira loja pelo formulário acima." />
      ) : (
        <ul className="mt-3 flex flex-col divide-y divide-border">
          {partnerships.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="flex min-w-0 items-center gap-3">
                <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-control bg-white ring-1 ring-border">
                  {p.logoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- private logo checked per request; the optimizer would cache it for everyone
                    <img src={p.logoUrl} alt="" className="size-full object-contain p-1" />
                  ) : (
                    <Store aria-hidden className="size-5 text-subtle-foreground" />
                  )}
                </span>
                <div className="min-w-0">
                  <p className="font-semibold">
                    {p.tradeName} <span className="font-normal text-muted-foreground">· {p.category}</span>
                  </p>
                  <p className="text-body-md text-muted-foreground">
                    {formatInteger(p.activeBenefits)} {p.activeBenefits === 1 ? "benefício ativo" : "benefícios ativos"}
                  </p>
                  <StatusNote status={p.status} since={p.statusChangedAt} reason={p.statusReason} />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-3">
                <PartnershipBadge partnership={p.status} store={p.storeStatus} school />
                {canManage ? <PartnershipActions partnershipId={p.id} status={p.status} side="school" otherName={p.tradeName} clientKind={clientKind} action={action} /> : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

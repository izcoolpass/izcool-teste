import { GraduationCap } from "lucide-react";
import { Card, CardHeader } from "@/shared/ui/card";
import { EmptyState } from "@/shared/ui/feedback";
import type { FormState } from "@/shared/ui/form-status";
import type { StorePartnershipView } from "../application/read-models";
import { PartnershipActions } from "./partnership-actions";
import { PartnershipBadge } from "./partnership-badge";
import { StatusNote } from "./partnership-status-note";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** The schools that invited the store. A pending one waits for its answer (V04). */
export function StorePartnershipList({ partnerships, action }: { partnerships: readonly StorePartnershipView[]; action: Action }) {
  return (
    <Card aria-labelledby="escolas">
      <CardHeader id="escolas" title="Instituições parceiras" description="Cada instituição tem os próprios benefícios. Aceite o convite para começar a atender os alunos ou colaboradores dela." />
      {partnerships.length === 0 ? (
        <EmptyState zeca icon={<GraduationCap />} title="Nenhuma instituição ainda" reason="Quando uma escola ou empresa convidar a loja, o convite aparece aqui." />
      ) : (
        <ul className="mt-3 flex flex-col divide-y divide-border">
          {partnerships.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="font-semibold">{p.schoolName}</p>
                <StatusNote status={p.status} since={p.statusChangedAt} reason={p.statusReason} />
              </div>
              <div className="flex flex-wrap items-center justify-end gap-3">
                <PartnershipBadge partnership={p.status} />
                <PartnershipActions partnershipId={p.id} status={p.status} side="partner" otherName={p.schoolName} clientKind={p.clientKind} action={action} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

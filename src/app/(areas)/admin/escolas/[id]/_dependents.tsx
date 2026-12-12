import { listApprovedDependents, listPendingSlotReleases, RemoveDependentButton, SlotReleaseQueue } from "@/modules/dependents";
import { Card, CardHeader } from "@/shared/ui/card";
import { decideSlotReleaseAsPlatformAction, removeDependentAsPlatformAction } from "../actions";

/**
 * D160 — support view of one institution's dependents for the super admin: the pending requests to free a
 * locked slot and the approved dependents, each with "Remover dependente" (reason required, the holder is told).
 */
export async function AdminSchoolDependents({ accountId, schoolId }: { accountId: string; schoolId: string }) {
  const viewer = { accountId };
  const [requests, approved] = await Promise.all([listPendingSlotReleases(viewer, schoolId), listApprovedDependents(viewer, schoolId)]);
  return (
    <Card aria-labelledby="dependentes-admin">
      <CardHeader id="dependentes-admin" title="Dependentes" description="Ação de suporte: a decisão fica no histórico, com o seu nome, e o titular recebe um aviso. Prefira que a própria instituição decida." />
      <div className="mt-4 flex flex-col gap-6">
        <section aria-labelledby="vagas-admin" className="flex flex-col gap-3">
          <h3 id="vagas-admin" className="text-body-md font-semibold">Pedidos para liberar vaga</h3>
          <SlotReleaseQueue requests={requests} decide={decideSlotReleaseAsPlatformAction} schoolId={schoolId} />
        </section>
        <section aria-labelledby="aprovados-admin" className="flex flex-col gap-3">
          <h3 id="aprovados-admin" className="text-body-md font-semibold">Dependentes aprovados</h3>
          {approved.length === 0 ? (
            <p className="text-body-md text-muted-foreground">Nenhum dependente aprovado.</p>
          ) : (
            <ul aria-label="Dependentes aprovados" className="flex flex-col divide-y divide-border">
              {approved.map((d) => (
                <li key={d.memberId} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="font-semibold break-words">{d.fullName}</span>
                    <span className="tabular text-label-sm text-muted-foreground">CPF {d.maskedCpf} · dependente de {d.holderName}</span>
                  </div>
                  <RemoveDependentButton memberId={d.memberId} name={d.fullName} action={removeDependentAsPlatformAction} schoolId={schoolId} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Card>
  );
}

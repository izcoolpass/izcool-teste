import type { Metadata, Route } from "next";
import {
  ApprovedDependents, DependentHistory, dependentsStaffActor, historyPageInput, listApprovedDependents, listDependentHistory, listPendingDependents, listPendingSlotReleases, PendingDependents,
  slotDeciderActor, SlotReleaseQueue, slotRulesOf, SlotRequestsSwitch,
} from "@/modules/dependents";
import { requireActor } from "@/modules/identity";
import { clientTerms } from "@/shared/domain/client-terms";
import { Badge } from "@/shared/ui/badge";
import { Card, CardHeader } from "@/shared/ui/card";
import { PageHeader } from "@/shared/ui/navigation";
import { Tabs } from "@/shared/ui/tabs";
import { ModerationTabs } from "../_moderacao/moderation-tabs";
import { decideDependentAction, decideSlotReleaseAction, removeDependentAsStaffAction, saveSlotRulesAction } from "./actions";

export const metadata: Metadata = { title: "Dependentes" };

const TABS = ["pedidos", "aprovados", "vagas", "historico"] as const;
const count = (n: number) => (n > 0 ? ` (${n})` : "");

/** D144 + D160 — dependent requests, slot release requests and the institution's history. Coordination (RH) and secretaria; only the coordination (RH) decides slots. */
export default async function SchoolDependentsPage({ searchParams }: PageProps<"/instituicao/dependentes">) {
  const actor = await requireActor("escola");
  const { schoolId } = dependentsStaffActor(actor);
  const isAdmin = slotDeciderActor(actor).by === "institution";
  const kind = actor.profile.clientKind ?? "school";
  const t = clientTerms(kind);
  const viewer = { accountId: actor.accountId };
  const query = await searchParams;
  const { page } = historyPageInput.parse({ page: query.page });
  const tab = TABS.find((x) => x === query.tab) ?? "pedidos";
  const [pending, approved, slots, slotRules, history] = schoolId
    ? await Promise.all([
        listPendingDependents(viewer, schoolId), listApprovedDependents(viewer, schoolId), listPendingSlotReleases(viewer, schoolId),
        slotRulesOf(viewer, schoolId), listDependentHistory(viewer, schoolId, kind, page),
      ])
    : [[], [], [], null, { rows: [], page: 1, hasMore: false }];

  const slotTab = (
    <div className="flex flex-col gap-6">
      {isAdmin && slotRules ? (
        <Card aria-labelledby="permitir-pedidos">
          <CardHeader
            id="permitir-pedidos"
            title="Pedidos para liberar vaga"
            description="Depois de uma remoção, a vaga fica travada por 6 meses. Com esta opção ligada, o titular pode pedir que você libere a vaga antes. Você decide cada pedido."
          />
          <div className="mt-4">
            <SlotRequestsSwitch rules={slotRules} action={saveSlotRulesAction} />
          </div>
        </Card>
      ) : null}
      <SlotReleaseQueue requests={slots} decide={isAdmin ? decideSlotReleaseAction : null} readOnlyNote={`Só ${t.theAdmin} decide os pedidos de vaga.`} />
    </div>
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        refresh
        title="Dependentes"
        actions={pending.length > 0 ? <Badge tone="warning">{pending.length === 1 ? "1 pedido aguardando" : `${pending.length} pedidos aguardando`}</Badge> : undefined}
        description={`Familiares que ${t.students} e ${t.employees} pedem para incluir. Ao aprovar, a vaga trava por 6 meses. Quem tem 18 anos ou mais recebe um convite por e-mail.`}
      />
      <ModerationTabs active="dependentes" />
      <Tabs
        label="Seções de dependentes"
        defaultTab={tab}
        tabs={[
          { id: "pedidos", label: `Pedidos${count(pending.length)}`, content: <PendingDependents pending={pending} kind={kind} decide={decideDependentAction} /> },
          { id: "aprovados", label: `Aprovados${count(approved.length)}`, content: <ApprovedDependents approved={approved} kind={kind} remove={removeDependentAsStaffAction} /> },
          { id: "vagas", label: `Pedidos de vaga${count(slots.length)}`, content: slotTab },
          { id: "historico", label: "Histórico", content: <DependentHistory history={history} hrefFor={(p) => `/instituicao/dependentes?tab=historico&page=${p}` as Route} /> },
        ]}
      />
    </div>
  );
}

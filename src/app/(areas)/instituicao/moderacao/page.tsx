import type { Metadata } from "next";
import { requireActor } from "@/modules/identity";
import { schoolPendingWork } from "@/modules/membership";
import { SchoolQueues } from "@/modules/tenancy";
import { PageHeader } from "@/shared/ui/navigation";
import { ModerationTabs } from "../_moderacao/moderation-tabs";

export const metadata: Metadata = { title: "Moderação" };

/** D171 — what members sent and is waiting for the office. Store offers have their own page: they are about stores. */
export default async function ModerationPage() {
  const work = await schoolPendingWork(await requireActor("escola"));
  return (
    <div className="flex flex-col gap-6">
      <PageHeader refresh title="Moderação" description="Pedidos dos membros que esperam uma decisão: fotos, correções de dados, responsáveis e dependentes." />
      <ModerationTabs active="moderacao" />
      <SchoolQueues photos={work.photos} changeRequests={work.changeRequests} dependentRequests={work.dependentRequests} offersToReview={null} />
    </div>
  );
}

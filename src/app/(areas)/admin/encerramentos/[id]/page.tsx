import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireActor } from "@/modules/identity";
import { ClosureAccess, ClosureDecision, closureDetail, ClosureFacts, ClosureProgressForm, ClosureStatusBadge, supportActor, supportDeps } from "@/modules/support";
import { BackLink, PageHeader } from "@/shared/ui/navigation";
import { cancelClosureAction, concludeClosureAction, updateClosureAction } from "../actions";

export const metadata: Metadata = { title: "Pedido de encerramento" };

/** D163 — one request: who asked, the accesses and contract, the progress and the decision. */
export default async function ClosurePage({ params }: PageProps<"/admin/encerramentos/[id]">) {
  const actor = supportActor(await requireActor("admin"));
  const result = await closureDetail(supportDeps(), actor, (await params).id);
  if (!result.success) notFound();
  const closure = result.data;
  const target = { requestId: closure.id, accountId: closure.accountId };
  const { status } = closure;

  return (
    <div className="flex flex-col gap-6">
      <BackLink href="/admin/encerramentos">Encerramentos</BackLink>
      <PageHeader title={closure.fullName} description={<ClosureStatusBadge status={status} />} />
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <ClosureFacts closure={closure} now={new Date()} />
        <ClosureAccess closure={closure} />
      </div>
      {status === "new" || status === "in_contact" ? (
        <>
          <ClosureProgressForm {...target} status={status} note={closure.internalNote ?? ""} action={updateClosureAction} />
          <ClosureDecision {...target} fullName={closure.fullName} blocked={closure.soleAdminOf.length > 0} cancel={cancelClosureAction} conclude={concludeClosureAction} />
        </>
      ) : null}
    </div>
  );
}

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireActor } from "@/modules/identity";
import { InviteStoreForm, partnerCategories, schoolPartnerships, SchoolPartnerList, schoolPartnersActor } from "@/modules/partners";
import { clientTerms } from "@/shared/domain/client-terms";
import { Alert } from "@/shared/ui/alert";
import { PageHeader } from "@/shared/ui/navigation";
import { inviteStoreAction, schoolPartnershipAction } from "../actions";

export const metadata: Metadata = { title: "Lojas parceiras" };

/** US6.1/US6.2 — the coordination invites stores and manages the parcerias of its school. */
export default async function SchoolPartnersPage() {
  const session = await requireActor("escola");
  const actor = schoolPartnersActor(session);
  const t = clientTerms(session.profile.clientKind);
  if (!actor.schoolId) notFound();
  const viewer = { accountId: actor.accountId };
  const [partnerships, categories] = await Promise.all([schoolPartnerships(viewer, actor.schoolId), partnerCategories(viewer)]);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader refresh title="Lojas parceiras" description={t.kind === "school" ? "Convide as lojas que dão desconto aos alunos e funcionários da escola." : "Convide as lojas que dão desconto aos colaboradores da empresa."} />
      {actor.isCoordinator ? (
        <InviteStoreForm categories={categories} action={inviteStoreAction} />
      ) : (
        <Alert tone="info" title={`Somente ${t.theAdmin} convida e gerencia lojas`}>
          Você pode ver as lojas parceiras. Para convidar ou pausar uma loja, fale com {t.theAdmin}.
        </Alert>
      )}
      <SchoolPartnerList partnerships={partnerships} action={schoolPartnershipAction} canManage={actor.isCoordinator} clientKind={session.profile.clientKind} />
    </div>
  );
}

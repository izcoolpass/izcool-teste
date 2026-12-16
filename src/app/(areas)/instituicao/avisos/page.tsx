import type { Metadata } from "next";
import { requireActor } from "@/modules/identity";
import { listSentSchoolNotices, noticeActor, SchoolNoticeForm, SentNotices } from "@/modules/notifications";
import { clientTerms } from "@/shared/domain/client-terms";
import { Alert } from "@/shared/ui/alert";
import { PageHeader } from "@/shared/ui/navigation";
import { previewSchoolNoticeAction, sendSchoolNoticeAction } from "./actions";

export const metadata: Metadata = { title: "Avisos" };

/** D145 — the coordination (RH) writes a notice to the families and members; the secretaria sees the list. */
export default async function SchoolNoticesPage() {
  const actor = await requireActor("escola");
  const { schoolId, canWrite } = noticeActor(actor);
  const t = clientTerms(actor.profile.clientKind);
  const sent = schoolId ? await listSentSchoolNotices(actor.accountId, schoolId) : { notices: [], lastWeek: 0, pushLastWeek: false };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Avisos" description={`Um canal direto da ${t.org} com ${t.students} e ${t.employees}, dentro do app. Os responsáveis dos menores recebem junto.`} />
      {canWrite ? (
        <SchoolNoticeForm terms={t} usedThisWeek={sent.lastWeek} pushUsed={sent.pushLastWeek} preview={previewSchoolNoticeAction} send={sendSchoolNoticeAction} />
      ) : (
        <Alert tone="info" title="Só leitura">{`Só ${t.theAdmin} envia avisos. ${t.Staff} acompanha a lista abaixo.`}</Alert>
      )}
      <SentNotices notices={sent.notices} terms={t} />
    </div>
  );
}

import type { Metadata } from "next";
import { z } from "zod";
import { requireActor } from "@/modules/identity";
import { PlatformNoticeForm, platformPushSettings, PushControls, recentSends, SendsTable, viewerOf } from "@/modules/notifications";
import { accountDetail, supportActor, supportDeps } from "@/modules/support";
import { PageHeader } from "@/shared/ui/navigation";
import { audienceLists } from "./_options";
import { previewPlatformNoticeAction, savePlatformPushSettingsAction, sendPlatformNoticeAction } from "./actions";

export const metadata: Metadata = { title: "Avisos da plataforma" };

/** D155 — the super admin writes a notice (or a system message), sees its reach first, and controls the push. */
export default async function PlatformNoticesPage({ searchParams }: PageProps<"/admin/avisos">) {
  const admin = await requireActor("admin");
  const viewer = viewerOf(admin);
  const conta = z.uuid().safeParse((await searchParams).conta);
  const [lists, sends, settings, account] = await Promise.all([
    audienceLists(admin.accountId),
    recentSends(viewer),
    platformPushSettings(viewer),
    conta.success ? accountDetail(supportDeps(), supportActor(admin), conta.data) : null,
  ]);
  const chosen = conta.success && account?.success ? { id: account.data.id, name: account.data.fullName } : null;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Avisos da plataforma" description="Comunicados e avisos do sistema para qualquer público, com o resultado de cada envio." />
      <PlatformNoticeForm options={{ ...lists, account: chosen }} preview={previewPlatformNoticeAction} send={sendPlatformNoticeAction} />
      {settings ? <PushControls settings={settings} action={savePlatformPushSettingsAction} /> : null}
      <SendsTable rows={sends} />
    </div>
  );
}

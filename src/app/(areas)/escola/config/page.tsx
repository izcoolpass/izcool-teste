import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireActor } from "@/modules/identity";
import { schoolPushControl, viewerOf } from "@/modules/notifications";
import { LogoForm, schoolSettings, SettingsForm, settingsActor } from "@/modules/tenancy";
import { clientTerms } from "@/shared/domain/client-terms";
import { DEMO_NO_UPLOAD } from "@/shared/domain/demo";
import { isDemoMode } from "@/shared/infrastructure/env";
import { Alert } from "@/shared/ui/alert";
import { PageHeader } from "@/shared/ui/navigation";
import { removeLogoAction, updateSettingsAction, uploadLogoAction } from "../actions";

export const metadata: Metadata = { title: "Configurações" };

/** Stitch 18 — the school's card: logo, color, value capture mode and WhatsApp (D91). */
export default async function SchoolSettingsPage() {
  const session = await requireActor("escola");
  const actor = settingsActor(session);
  if (!actor.schoolId) notFound();
  const [settings, push] = await Promise.all([schoolSettings({ accountId: actor.accountId }, actor.schoolId), schoolPushControl(viewerOf(session), actor.schoolId)]);
  if (!settings) notFound();
  const readOnly = !actor.isCoordinator;
  const t = clientTerms(actor.clientKind);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Configurações" description={`A carteirinha digital leva o logo e a cor da ${t.org}. As mudanças valem na hora para todos os ${t.students}.`} />
      {readOnly ? (
        <Alert tone="info" title={`Somente ${t.theAdmin} altera estas configurações`}>
          Você pode ver como a carteirinha está. Para mudar algo, fale com {t.theAdmin}.
        </Alert>
      ) : null}
      <SettingsForm
        school={{ name: settings.schoolName, prefix: settings.prefix, logoUrl: settings.logoUrl }}
        initial={{ brandColor: settings.brandColor, valueCaptureMode: settings.valueCaptureMode, whatsapp: settings.whatsapp, weeklyPushCap: settings.weeklyPushCap }}
        action={updateSettingsAction}
        readOnly={readOnly}
        terms={t}
        {...(push ? { pushCap: { max: push.maxWeeklyCap, locked: push.locked } } : {})}
        logo={<LogoForm logoUrl={settings.logoUrl} upload={uploadLogoAction} remove={removeLogoAction} disabled={readOnly || isDemoMode()} note={isDemoMode() ? DEMO_NO_UPLOAD : undefined} terms={t} />}
      />
    </div>
  );
}

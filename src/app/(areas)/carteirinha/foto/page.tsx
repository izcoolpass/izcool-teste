import type { Metadata } from "next";
import { requireActor } from "@/modules/identity";
import { memberSelf, OwnPhotoStatus, ownPhotos, PhotoGuide, PhotoUploader } from "@/modules/membership";
import { clientTerms } from "@/shared/domain/client-terms";
import { DEMO_NO_UPLOAD } from "@/shared/domain/demo";
import { isDemoMode } from "@/shared/infrastructure/env";
import { Alert } from "@/shared/ui/alert";
import { Card, CardHeader } from "@/shared/ui/card";
import { PageHeader } from "@/shared/ui/navigation";
import { cancelPhotoAction, submitPhotoAction, uploadPhotoAction } from "../actions";
import { wardFirstName } from "../_copy";

export const metadata: Metadata = { title: "Minha foto" };

/** US4.2 — send, preview and follow the photo of the active card (D89). The school decides. */
export default async function MyPhotoPage() {
  const actor = await requireActor("membro");
  const { memberId } = memberSelf(actor);
  const photos = memberId ? await ownPhotos({ accountId: actor.accountId }, memberId) : null;
  const child = wardFirstName(actor);
  const t = clientTerms(actor.profile.clientKind);
  const hasPhoto = Boolean(photos?.approved || photos?.pending);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={child ? `Foto de ${child}` : "Minha foto"}
        description={
          child
            ? `A foto é o que o atendente confere no balcão. Sem foto aprovada pela ${t.org}, os descontos de ${child} ficam bloqueados.`
            : `A foto é o que o atendente confere no balcão. Sem foto aprovada pela ${t.org}, os descontos ficam bloqueados.`
        }
      />
      {photos ? <OwnPhotoStatus photos={photos} ward={child} org={t.org} /> : null}
      {isDemoMode() ? (
        <Alert tone="info" title="Envio de foto desligado">{DEMO_NO_UPLOAD}</Alert>
      ) : photos?.cardActive ? (
        <Card aria-labelledby="enviar">
          <CardHeader id="enviar" title={hasPhoto ? "Trocar a foto" : child ? `Enviar a foto de ${child}` : "Enviar sua foto"} />
          <div className="mt-4 flex flex-col gap-6">
            {photos.draft ? null : <PhotoGuide />}
            <PhotoUploader upload={uploadPhotoAction} submit={submitPhotoAction} cancel={cancelPhotoAction} draft={photos.draft} hasPhoto={hasPhoto} org={t.org} />
          </div>
        </Card>
      ) : (
        <Alert tone="warning" title={child ? `A carteirinha de ${child} não está ativa` : "Sua carteirinha não está ativa"}>
          Só uma carteirinha ativa recebe foto nova. Fale com a {t.org}.
        </Alert>
      )}
    </div>
  );
}

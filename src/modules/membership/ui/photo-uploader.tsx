"use client";

import { Send } from "lucide-react";
import { useState, useTransition } from "react";
import { Button } from "@/shared/ui/button";
import { FormError, type FormState } from "@/shared/ui/form-status";
import { formatDateTimeShort } from "@/shared/ui/format";
import { toast } from "@/shared/ui/toast-store";
import { PhotoFrame } from "./photo-frame";
import { PhotoPickers } from "./photo-pickers";
import { shrinkPhoto } from "./photo-shrink";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

const SEND_FAILED: FormState = {
  success: false,
  error: { code: "UNAVAILABLE", message: "Não foi possível enviar a foto. Confira a conexão e tente de novo." },
};

const NOT_AN_IMAGE: FormState = {
  success: false,
  error: { code: "VALIDATION_FAILED", message: "Este arquivo não é uma foto. Escolha uma foto JPG, PNG ou WebP." },
};

/**
 * US4.2 — pick a photo → the server crops and re-encodes it into a draft → the member sees exactly
 * that result and confirms it, or picks another (D89). Ids come from the server; the card from the session.
 */
export function PhotoUploader({ upload, submit, draft, hasPhoto, org = "escola" }: {
  upload: Action;
  /** escola · empresa (D143). */
  org?: string;
  submit: Action;
  draft: { id: string; url: string | null; expiresAt: string } | null;
  hasPhoto: boolean;
}) {
  const [state, setState] = useState<FormState>(null);
  const [uploading, startUpload] = useTransition();
  const [sending, startSend] = useTransition();

  const pick = (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    // The Android chooser has no filter (D170): stop a video or a PDF before uploading it.
    if (file.type && !file.type.startsWith("image/")) return setState(NOT_AN_IMAGE);
    startUpload(async () => {
      const data = new FormData();
      data.set("photo", await shrinkPhoto(file), "foto.jpg");
      setState(await upload(null, data).catch(() => SEND_FAILED));
    });
  };

  const send = (photoId: string) => {
    startSend(async () => {
      const data = new FormData();
      data.set("photoId", photoId);
      const result = await submit(null, data).catch(() => SEND_FAILED);
      setState(result);
      if (result?.success) toast.success(`Foto enviada. A ${org} vai conferir e responder por aqui.`);
    });
  };

  const pickers = <PhotoPickers again={draft !== null} hasPhoto={hasPhoto} loading={uploading} disabled={sending} onPick={pick} />;

  return (
    <div className="flex flex-col gap-4">
      <FormError state={state?.success ? null : state} title="Não foi possível usar esta foto" />
      {draft ? (
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
          <PhotoFrame url={draft.url} alt="Prévia da sua nova foto" className="mx-auto max-w-56 sm:mx-0" />
          <div className="flex flex-col gap-3">
            <p className="text-body-md font-semibold">É assim que a foto vai aparecer na carteirinha.</p>
            <p className="text-body-md text-muted-foreground">
              Se o rosto estiver bem enquadrado, envie para a {org}. Se não, escolha outra. A prévia vale até {formatDateTimeShort(draft.expiresAt)}.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button onPress={() => send(draft.id)} loading={sending} isDisabled={uploading}>
                <Send aria-hidden />
                Enviar para aprovação
              </Button>
              {pickers}
            </div>
          </div>
        </div>
      ) : (
        pickers
      )}
      {uploading ? (
        <p role="status" className="text-label-sm text-muted-foreground">
          Preparando a prévia…
        </p>
      ) : null}
    </div>
  );
}

"use client";

import { Send, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useTransition } from "react";
import { Button } from "@/shared/ui/button";
import type { FormState } from "@/shared/ui/form-status";
import { formatTime } from "@/shared/ui/format";
import { toast } from "@/shared/ui/toast-store";
import { PhotoFrame } from "./photo-frame";
import { PhotoPickers } from "./photo-pickers";
import { shrinkPhoto } from "./photo-shrink";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

const SEND_FAILED: FormState = {
  success: false,
  error: { code: "UNAVAILABLE", message: "Confira a conexão e tente de novo." },
};

const CANCEL_FAILED: FormState = {
  success: false,
  error: { code: "UNAVAILABLE", message: "A prévia continua aqui e é apagada sozinha no horário indicado. Confira a conexão e tente de novo." },
};

const NOT_AN_IMAGE = "Este arquivo não é uma foto. Escolha uma foto JPG, PNG ou WebP.";

/** The reason a photo was refused, spoken as a toast only (a field error would hide it: the form has no field to show it on). */
const refuse = (message: string, title = "Não foi possível usar esta foto") => toast.error(title, { description: message });
function refused(result: FormState, title?: string): boolean {
  if (!result || result.success) return false;
  refuse(result.error.message, title);
  return true;
}

/**
 * US4.2 — pick a photo → the server crops and re-encodes it into a draft → the member sees exactly
 * that result and confirms it, or picks another (D89). Ids come from the server; the card from the session.
 */
export function PhotoUploader({ upload, submit, cancel, draft, hasPhoto, org = "escola" }: {
  upload: Action;
  /** escola · empresa (D143). */
  org?: string;
  submit: Action;
  /** D177 — throws the unsent preview away. */
  cancel: () => Promise<FormState>;
  draft: { id: string; url: string | null; expiresAt: string } | null;
  hasPhoto: boolean;
}) {
  const router = useRouter();
  const [uploading, startUpload] = useTransition();
  const [sending, startSend] = useTransition();
  const [cancelling, startCancel] = useTransition();
  const expiresAt = draft ? new Date(draft.expiresAt).getTime() : null;

  // D177: the preview is deleted on the server at that time; the page follows it, unless a send is in flight.
  useEffect(() => {
    if (expiresAt === null || sending) return;
    const timer = setTimeout(() => {
      router.refresh();
      toast.info("A prévia venceu. Escolha a foto de novo.");
    }, Math.max(0, expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [expiresAt, sending, router]);

  const pick = (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    // The Android chooser has no filter (D170): stop a video or a PDF before uploading it.
    if (file.type && !file.type.startsWith("image/")) return refuse(NOT_AN_IMAGE);
    startUpload(async () => {
      const data = new FormData();
      data.set("photo", await shrinkPhoto(file), "foto.jpg");
      refused(await upload(null, data).catch(() => SEND_FAILED));
    });
  };

  const send = (photoId: string) => {
    startSend(async () => {
      const data = new FormData();
      data.set("photoId", photoId);
      const result = await submit(null, data).catch(() => SEND_FAILED);
      if (!refused(result, "Não foi possível enviar a foto")) toast.success(`Foto enviada. A ${org} vai conferir e responder por aqui.`);
    });
  };

  const discard = () => {
    startCancel(async () => {
      const result = await cancel().catch(() => CANCEL_FAILED);
      if (!refused(result, "Não foi possível cancelar a foto")) toast.success("Foto cancelada.", hasPhoto ? { description: "Sua foto atual continua valendo." } : {});
    });
  };

  const pickers = <PhotoPickers again={draft !== null} hasPhoto={hasPhoto} loading={uploading} disabled={sending || cancelling} onPick={pick} />;

  return (
    <div className="flex flex-col gap-4">
      {draft ? (
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
          <PhotoFrame url={draft.url} alt="Prévia da sua nova foto" className="mx-auto max-w-56 sm:mx-0" />
          <div className="flex flex-col gap-3">
            <p className="text-body-md font-semibold">É assim que a foto vai aparecer na carteirinha.</p>
            <p className="text-body-md text-muted-foreground">
              Se o rosto estiver bem enquadrado, envie para a {org}. Se não, escolha outra. A prévia vale até {formatTime(draft.expiresAt)} e é apagada se você não enviar.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button onPress={() => send(draft.id)} loading={sending} isDisabled={uploading || cancelling}>
                <Send aria-hidden />
                Enviar para aprovação
              </Button>
              {pickers}
              <Button variant="ghost" onPress={discard} loading={cancelling} isDisabled={uploading || sending}>
                <X aria-hidden />
                Cancelar
              </Button>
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

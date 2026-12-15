"use client";

import { Check, X, ZoomIn } from "lucide-react";
import { useActionState, useState, useTransition, type ReactNode } from "react";
import { Button } from "@/shared/ui/button";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { Modal } from "@/shared/ui/modal";
import { SelectField } from "@/shared/ui/select-field";
import { TextareaField } from "@/shared/ui/textarea-field";
import { toast } from "@/shared/ui/toast-store";
import { REJECTION_LABEL, REJECTION_REASONS } from "../domain/photo";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

const REASON_OPTIONS = REJECTION_REASONS.map((value) => ({ value, label: REJECTION_LABEL[value] }));

/** The approve / reject pair. `onDone` runs after a successful decision (the zoom closes). */
function ReviewActions({ photoId, memberName, action, onDone }: { photoId: string; memberName: string; action: Action; onDone?: () => void }) {
  const [rejecting, setRejecting] = useState(false);
  const [approveState, setApproveState] = useState<FormState>(null);
  const [approving, startApprove] = useTransition();

  const approve = () => {
    const data = new FormData();
    data.set("photoId", photoId);
    data.set("decision", "approve");
    startApprove(async () => {
      const result = await action(null, data);
      setApproveState(result);
      if (result?.success) {
        toast.success(`Foto de ${memberName} aprovada.`);
        onDone?.();
      }
    });
  };

  const [rejectState, reject, rejectPending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result?.success) {
      setRejecting(false);
      onDone?.();
      toast.success("Foto recusada. O membro vê o motivo e pode enviar outra.");
    }
    return result;
  }, null);

  return (
    <div className="flex flex-col gap-2">
      <FormError state={approveState?.success ? null : approveState} title="Não foi possível aprovar" />
      <div className="grid grid-cols-2 gap-2">
        <Button variant="danger-outline" onPress={() => setRejecting(true)} isDisabled={approving}>
          <X aria-hidden />
          Recusar
        </Button>
        <Button variant="approved" onPress={approve} loading={approving}>
          <Check aria-hidden />
          Aprovar
        </Button>
      </div>

      <Modal isOpen={rejecting} onOpenChange={setRejecting} title="Recusar esta foto?" description={memberName} dismissable={!rejectPending}>
        <form action={reject} onSubmit={keepFormSubmit(reject)} className="flex flex-col gap-4 pb-6">
          <input type="hidden" name="photoId" value={photoId} />
          <input type="hidden" name="decision" value="reject" />
          <FormError state={rejectState} title="Não foi possível recusar" />
          <SelectField name="reason" label="Motivo" options={REASON_OPTIONS} isRequired errors={fieldErrors(rejectState, "reason")} />
          <TextareaField name="note" label="Observação para o membro" optional rows={3} maxLength={280} errors={fieldErrors(rejectState, "note")} />
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onPress={() => setRejecting(false)} isDisabled={rejectPending}>
              Cancelar
            </Button>
            <Button type="submit" variant="danger" loading={rejectPending}>
              Recusar foto
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

interface ZoomPhotos {
  url: string | null;
  /** The approved photo, when there is one to compare against. */
  currentUrl: string | null;
}

function ZoomImage({ url, alt, caption }: { url: string; alt: string; caption?: string }) {
  return (
    <figure className="flex min-w-0 flex-1 flex-col items-center gap-1">
      {/* eslint-disable-next-line @next/next/no-img-element -- private photo checked per request (D90) */}
      <img src={url} alt={alt} className="max-h-[55dvh] w-auto max-w-full rounded-card object-contain ring-1 ring-border" />
      {caption ? <figcaption className="text-label-sm font-semibold">{caption}</figcaption> : null}
    </figure>
  );
}

/** The decided card unmounts and takes the focus with it: land on the page heading instead of `<body>`. */
function focusQueueHeading() {
  setTimeout(() => {
    const heading = document.querySelector<HTMLElement>("h1");
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus();
  }, 100);
}

/**
 * US4.3 — the card of one queued photo. A button over the thumbnails opens the photo large
 * (fit to the viewport) with the same approve / reject actions; `children` is the text below them.
 */
export function PhotoReview({ photoId, memberName, action, photos, thumbnails, children }: { photoId: string; memberName: string; action: Action; photos: ZoomPhotos; thumbnails: ReactNode; children?: ReactNode }) {
  const [zoomed, setZoomed] = useState(false);
  return (
    <>
      <div className="relative">
        {thumbnails}
        <button
          type="button"
          onClick={() => setZoomed(true)}
          aria-label={`Ampliar a foto de ${memberName}`}
          className="absolute inset-0 cursor-zoom-in rounded-card outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        />
        <span aria-hidden className="pointer-events-none absolute top-2 right-2 grid size-8 place-items-center rounded-full bg-card text-foreground shadow-sm ring-1 ring-card-ring [&_svg]:size-4">
          <ZoomIn />
        </span>
      </div>
      {children}
      <ReviewActions photoId={photoId} memberName={memberName} action={action} />
      <Modal isOpen={zoomed} onOpenChange={setZoomed} title={memberName} description="Confira se a foto mostra bem o rosto." size="lg" tone="neutral">
        <div className="flex gap-3">
          {photos.url ? <ZoomImage url={photos.url} alt={`Nova foto de ${memberName}`} caption={photos.currentUrl ? "Nova" : undefined} /> : null}
          {photos.currentUrl ? <ZoomImage url={photos.currentUrl} alt={`Foto atual de ${memberName}`} caption="Atual" /> : null}
        </div>
        <div className="pb-6">
          <ReviewActions photoId={photoId} memberName={memberName} action={action} onDone={() => {
            setZoomed(false);
            focusQueueHeading();
          }} />
        </div>
      </Modal>
    </>
  );
}

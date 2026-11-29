import type { ReactNode } from "react";
import { Alert } from "@/shared/ui/alert";
import { Badge } from "@/shared/ui/badge";
import { formatDate, formatDateTimeShort } from "@/shared/ui/format";
import { REJECTION_LABEL, REJECTION_TIP } from "../domain/photo";
import type { OwnPhotos } from "../application/read-models";
import { PhotoFrame } from "./photo-frame";

function Shown({ url, alt, badge, caption }: { url: string | null; alt: string; badge: ReactNode; caption: string }) {
  return (
    <figure className="flex w-40 flex-col gap-2">
      <PhotoFrame url={url} alt={alt} />
      <figcaption className="flex flex-col items-start gap-1">
        {badge}
        <span className="tabular text-label-sm text-muted-foreground">{caption}</span>
      </figcaption>
    </figure>
  );
}

/**
 * Where the member's photo stands (D89): the approved one still in force, the one waiting for the
 * school, and the latest rejection with its reason and how to fix it.
 */
export function OwnPhotoStatus({ photos, ward = null, org = "escola" }: { photos: OwnPhotos; /** The child's first name under a guardian profile (D134). */ ward?: string | null; /** escola · empresa (D143). */ org?: string }) {
  const { approved, pending, rejected } = photos;
  const photoOf = ward ? `a foto de ${ward}` : "sua foto";
  return (
    <div className="flex flex-col gap-4">
      {rejected ? (
        <Alert tone="danger" title={`A ${org} recusou ${ward ? `a última foto de ${ward}` : "sua última foto"}: ${REJECTION_LABEL[rejected.reason]}`}>
          <p>{REJECTION_TIP[rejected.reason]}</p>
          {rejected.note ? <p className="mt-1">Observação da {org}: {rejected.note}</p> : null}
          {approved ? <p className="mt-1">{ward ? `A foto aprovada de ${ward} continua valendo.` : "Sua foto aprovada continua valendo."}</p> : null}
        </Alert>
      ) : null}
      {approved || pending ? (
        <div className="flex flex-wrap justify-center gap-4 rounded-card bg-card p-5 shadow-sm ring-1 ring-card-ring">
          {approved ? (
            <Shown url={approved.url} alt={`${photoOf.charAt(0).toUpperCase()}${photoOf.slice(1)} aprovada`} badge={<Badge tone="success">Foto aprovada</Badge>} caption={`Aprovada em ${formatDate(approved.approvedAt)}`} />
          ) : null}
          {pending ? (
            <Shown url={pending.url} alt={`${photoOf.charAt(0).toUpperCase()}${photoOf.slice(1)} aguardando a ${org}`} badge={<Badge tone="warning">Aguardando a {org}</Badge>} caption={`Enviada em ${formatDateTimeShort(pending.submittedAt)}`} />
          ) : null}
        </div>
      ) : null}
      {pending && approved ? (
        <p className="text-center text-body-md text-muted-foreground">Até a {org} aprovar a nova foto, a carteirinha continua com a foto atual.</p>
      ) : null}
      {pending && !approved ? (
        <p className="text-center text-body-md text-muted-foreground">Os descontos ficam liberados assim que a {org} aprovar a foto.</p>
      ) : null}
    </div>
  );
}

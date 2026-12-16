import { Camera } from "lucide-react";
import type { Metadata, Route } from "next";
import { requireActor } from "@/modules/identity";
import { membershipActor, PhotoFrame, photoQueue, photoQueueQuery, PhotoReview, QUEUE_PAGE_SIZE, type QueuedPhoto } from "@/modules/membership";
import { clientTerms, type ClientTerms } from "@/shared/domain/client-terms";
import { EmptyState } from "@/shared/ui/feedback";
import { formatDateTimeShort } from "@/shared/ui/format";
import { PageHeader, Pagination } from "@/shared/ui/navigation";
import { ModerationTabs } from "../_moderacao/moderation-tabs";
import { reviewPhotoAction } from "../actions";

export const metadata: Metadata = { title: "Fotos" };

function QueueCard({ photo, t }: { photo: QueuedPhoto; t: ClientTerms }) {
  const thumbnails = (
    <div className={photo.currentUrl ? "grid grid-cols-2 gap-2" : "mx-auto w-full max-w-48"}>
      <figure className="flex flex-col gap-1">
        <PhotoFrame url={photo.url} alt={`Nova foto de ${photo.fullName}`} />
        {photo.currentUrl ? <figcaption className="text-center text-label-sm font-semibold">Nova</figcaption> : null}
      </figure>
      {photo.currentUrl ? (
        <figure className="flex flex-col gap-1">
          <PhotoFrame url={photo.currentUrl} alt={`Foto atual de ${photo.fullName}`} />
          <figcaption className="text-center text-label-sm text-muted-foreground">Atual</figcaption>
        </figure>
      ) : null}
    </div>
  );
  return (
    <li className="flex flex-col gap-3 rounded-card bg-card p-4 ring-1 ring-card-ring">
      <PhotoReview photoId={photo.id} memberName={photo.fullName} action={reviewPhotoAction} photos={{ url: photo.url, currentUrl: photo.currentUrl }} thumbnails={thumbnails}>
        <div className="flex flex-col">
          <h2 className="font-display font-semibold">{photo.fullName}</h2>
          <p className="tabular text-label-sm text-muted-foreground">
            {photo.kind === "student" ? t.Student : t.Employee} · {photo.memberCode}
            {photo.detail ? ` · ${photo.detail}` : ""}
          </p>
          <p className="tabular text-label-sm text-muted-foreground">Enviada em {formatDateTimeShort(photo.submittedAt)}</p>
        </div>
      </PhotoReview>
    </li>
  );
}

/** Stitch 15 — the photo queue (US4.3, D89), oldest first. No CPF and no birth date here. */
export default async function PhotoQueuePage({ searchParams }: PageProps<"/instituicao/fotos">) {
  const actor = await requireActor("escola");
  const { schoolId } = membershipActor(actor);
  const t = clientTerms(actor.profile.clientKind);
  const { page } = photoQueueQuery.parse(await searchParams);
  const queue = schoolId ? await photoQueue({ accountId: actor.accountId }, schoolId, page) : { rows: [], total: 0 };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        refresh
        title="Fotos"
        description="Confira se a foto mostra bem o rosto de quem usa a carteirinha. Quando já existe uma foto aprovada, ela aparece ao lado para comparar."
      />
      <ModerationTabs active="fotos" />
      {queue.rows.length === 0 ? (
        <EmptyState icon={<Camera />} title="Nenhuma foto aguardando" reason="Quando um membro enviar uma foto, ela aparece aqui para você aprovar ou recusar." />
      ) : (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {queue.rows.map((photo) => (
            <QueueCard key={photo.id} photo={photo} t={t} />
          ))}
        </ul>
      )}
      <Pagination
        page={page}
        pageCount={Math.ceil(queue.total / QUEUE_PAGE_SIZE)}
        total={queue.total}
        noun="fotos na fila"
        nounOne="foto na fila"
        hrefFor={(p) => `/instituicao/fotos?page=${p}` as Route}
      />
    </div>
  );
}

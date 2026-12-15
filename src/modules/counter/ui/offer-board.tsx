import { CircleMinus, Handshake, Pencil, RotateCcw, Sparkles } from "lucide-react";
import type { ReactNode } from "react";
import { discountLabel, OFFER_TYPE_HELP, OfferRules, OfferTypeBadge } from "@/modules/offers";
import { Alert } from "@/shared/ui/alert";
import { Badge, type BadgeTone } from "@/shared/ui/badge";
import { cn } from "@/shared/ui/cn";
import { EmptyState } from "@/shared/ui/feedback";
import { formatDate } from "@/shared/ui/format";
import type { BoardEntry, OfferBoard } from "../application/offer-board";
import { CHANGE_WINDOW_DAYS, type OfferChangeKind } from "../domain/offer-change";

const CHANGE: Record<OfferChangeKind, { label: string; tone: BadgeTone; icon: ReactNode }> = {
  new: { label: "Nova", tone: "success", icon: <Sparkles aria-hidden /> },
  changed: { label: "Mudou", tone: "warning", icon: <Pencil aria-hidden /> },
  back: { label: "Voltou", tone: "success", icon: <RotateCcw aria-hidden /> },
  removed: { label: "Saiu", tone: "danger", icon: <CircleMinus aria-hidden /> },
};

function ChangeBadge({ kind }: { kind: OfferChangeKind }) {
  const c = CHANGE[kind];
  return <Badge tone={c.tone} icon={c.icon}>{c.label}</Badge>;
}

/** What changed lately, newest first: what left the counter appears only here. */
function Changes({ changes }: { changes: OfferBoard["changes"] }) {
  return (
    <section aria-labelledby="mudancas" className="flex flex-col gap-3 rounded-card border border-brand/30 bg-brand-soft p-4">
      <h2 id="mudancas" className="text-title-md text-brand-soft-foreground">O que mudou nos últimos {CHANGE_WINDOW_DAYS} dias</h2>
      <ul className="flex flex-col gap-2">
        {changes.map(({ offer, change }) => (
          <li key={offer.id} className="flex flex-col items-start gap-1 rounded-control bg-card p-3 text-body-md sm:flex-row sm:items-center sm:gap-3">
            <ChangeBadge kind={change.kind} />
            <span className="min-w-0 flex-1">
              <span className="font-semibold">{offer.title}</span> · {offer.schoolName}
              {change.reason ? <span className="block text-muted-foreground">{change.reason}. Não aplique este desconto.</span> : null}
            </span>
            <span className="tabular text-muted-foreground">{formatDate(change.at, offer.timeZone)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function OfferCard({ entry: { offer, change } }: { entry: BoardEntry }) {
  const { terms } = offer;
  return (
    <li className={cn("flex flex-col gap-3 rounded-card bg-card p-4 shadow-sm", change ? "ring-2 ring-brand" : "ring-1 ring-card-ring")}>
      <div className="flex flex-wrap items-center gap-2">
        <OfferTypeBadge type={terms.offerType} />
        {change ? <ChangeBadge kind={change.kind} /> : null}
      </div>
      <div className="flex flex-col gap-1">
        <h3 className="text-title-md">{offer.title}</h3>
        <p className="text-body-lg font-semibold text-approved">{discountLabel(terms.discountType, terms.discountValue)}</p>
        {offer.description ? <p className="text-body-md whitespace-pre-line">{offer.description}</p> : null}
      </div>
      <OfferRules offer={terms} timeZone={offer.timeZone} />
      {offer.conditions ? (
        <div className="text-body-md">
          <p className="font-semibold">Condições</p>
          <p className="whitespace-pre-line text-muted-foreground">{offer.conditions}</p>
        </div>
      ) : null}
      <p className="mt-auto border-t border-border pt-3 text-body-md text-muted-foreground">{OFFER_TYPE_HELP[terms.offerType]}</p>
    </li>
  );
}

/** D166 — Parcerias: read-only, for the attendant to learn each institution's benefits and what changed. */
export function OfferBoardView({ board }: { board: OfferBoard }) {
  if (board.schools.length === 0 && board.changes.length === 0) {
    return <EmptyState icon={<Handshake />} title="Nenhuma parceria ativa" reason="Quando a loja tiver parceria com uma instituição, os benefícios aparecem aqui." />;
  }
  return (
    <div className="flex flex-col gap-8">
      {board.changes.length > 0 ? <Changes changes={board.changes} /> : null}
      {board.schools.map((s) => (
        <section key={s.id} aria-labelledby={`inst-${s.id}`} className="flex flex-col gap-3">
          <h2 id={`inst-${s.id}`} className="text-headline-md">{s.name}</h2>
          {s.paused ? (
            <Alert tone="warning" title="Parceria pausada">Nenhum desconto desta instituição vale agora.</Alert>
          ) : s.offers.length === 0 ? (
            <p className="text-body-md text-muted-foreground">A loja não tem oferta ativa para esta instituição agora.</p>
          ) : (
            <ul aria-label={`Benefícios de ${s.name}`} className="grid gap-4 md:grid-cols-2">
              {s.offers.map((e) => <OfferCard key={e.offer.id} entry={e} />)}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}

import type { Route } from "next";
import { Alert } from "@/shared/ui/alert";
import { ButtonLink } from "@/shared/ui/button-link";
import { PageHeader } from "@/shared/ui/navigation";
import type { OfferBoard } from "../application/offer-board";
import { MarkOffersSeen } from "./mark-offers-seen";
import { OfferBoardView } from "./offer-board";

/** D166 — the same page on the attendant's link and on the owner's counter. `board` null = it could not be read. */
export function OfferBoardPage({ board, href, markSeen }: { board: OfferBoard | null; href: string; markSeen: () => Promise<unknown> }) {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-8">
      <PageHeader title="Parcerias" description="Os benefícios que a loja dá a cada instituição. Use para tirar dúvidas antes de aplicar um desconto." />
      {board ? (
        <OfferBoardView board={board} />
      ) : (
        <Alert tone="danger" title="Não foi possível carregar as parcerias" action={<ButtonLink href={href as Route} variant="secondary">Tentar de novo</ButtonLink>}>
          Os descontos continuam funcionando em Validar. Tente de novo em instantes.
        </Alert>
      )}
      {board && board.unseen > 0 ? <MarkOffersSeen action={markSeen} /> : null}
    </div>
  );
}

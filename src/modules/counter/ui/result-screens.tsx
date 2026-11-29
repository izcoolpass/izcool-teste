import { Button } from "@/shared/ui/button";
import type { LookupCardView } from "../application/counter";
import type { UseResult } from "../application/ports";
import { ActionCard, Approval, CardIdentity, CardPhoto, Refusal, savedText, VerdictBackdrop, VerdictColumns, WhoCard } from "./verdict-parts";

/** Nothing found for what was typed: red band, then the way to try again. */
export function NotFoundScreen({ onBack }: { onBack: () => void }) {
  return (
    <VerdictBackdrop tone="red" band={<Refusal reason="nao_encontrado" heading />}>
      <div className="mx-auto w-full max-w-xl">
        <ActionCard tone="red" title="O que fazer">
          <Button variant="primary" size="counter" onPress={onBack}>Nova consulta</Button>
        </ActionCard>
      </div>
    </VerdictBackdrop>
  );
}

/** The verdict flipped between the lookup and the confirmation (US8.3): red, with the new reason and who it is. */
export function FlippedScreen({ use, card, onBack }: { use: Extract<UseResult, { approved: false }>; card: LookupCardView; onBack: () => void }) {
  return (
    <VerdictBackdrop tone="red" band={<Refusal reason={use.reason} nextAt={use.nextAt} detail={use.detail} timeZone={card.timeZone} heading />}>
      <VerdictColumns>
        <WhoCard refused>
          <CardPhoto url={card.photoUrl} name={card.name} />
          <CardIdentity card={card} refused level={2} />
        </WhoCard>
        <ActionCard tone="red" title="O que fazer">
          <Button variant="primary" size="counter" onPress={onBack}>Nova consulta</Button>
        </ActionCard>
      </VerdictColumns>
    </VerdictBackdrop>
  );
}

/** The use is on record: green band, what it saved, who it was, and the way to the next customer. */
export function UsedScreen({ use, card, onNext }: { use: Extract<UseResult, { approved: true }>; card: LookupCardView; onNext: () => void }) {
  return (
    <VerdictBackdrop tone="green" band={<Approval title="Uso registrado" hint={savedText(use.saving.savedCents, use.saving.mode)} heading />}>
      <VerdictColumns>
        <WhoCard refused={false}>
          <CardPhoto url={card.photoUrl} name={card.name} />
          <CardIdentity card={card} refused={false} level={2} />
        </WhoCard>
        <ActionCard tone="green" title="Próximo passo">
          {use.duplicate ? <p className="text-body-md text-subtle-foreground">Este uso já tinha sido registrado agora há pouco.</p> : null}
          {use.courtesy ? <p className="text-body-md text-subtle-foreground">Cortesia única usada. A instituição foi avisada.</p> : null}
          <Button variant="primary" size="counter" onPress={onNext}>Próximo cliente</Button>
        </ActionCard>
      </VerdictColumns>
    </VerdictBackdrop>
  );
}

"use client";

import { useState } from "react";
import { clientTerms } from "@/shared/domain/client-terms";
import { Button } from "@/shared/ui/button";
import type { LookupCardView } from "../application/counter";
import type { Method, UseResult } from "../application/ports";
import { missingPhotoText } from "../domain/messages";
import { ConfirmForm, type ConfirmAction } from "./confirm-form";
import { ActionCard, Approval, CardIdentity, CardPhoto, Refusal, VerdictSplit, WhoCard } from "./verdict-parts";

export type { ConfirmAction } from "./confirm-form";

/**
 * One card's result (§5.5): GREEN with the large photo, name, birth date and the offer to confirm,
 * or RED with the reason, each as a coloured verdict band over a light sheet with who and what to do. The courtesy path (US8.4) is the red screen's one action when the only
 * problem is administrative and the card has not used it yet.
 */
export function CardVerdict({ card, method, action, onResult, onBack, onSwitch }: { card: LookupCardView; method: Method; action: ConfirmAction; onResult: (use: UseResult) => void; onBack: () => void; onSwitch?: () => void }) {
  const [courtesy, setCourtesy] = useState(false);
  const usable = card.offers.some((o) => o.verdict.ok);
  const refused = card.problems.length > 0;

  const who = (
    <WhoCard refused={refused || !usable}>
      <CardPhoto url={card.photoUrl} name={card.name} />
      <CardIdentity card={card} refused={refused || !usable} />
    </WhoCard>
  );

  if (!refused && usable) {
    return (
      <VerdictSplit
        tone="green"
        verdict={<Approval />}
        who={who}
        actions={
          <ActionCard tone="green" title="Conceder o benefício">
            <ConfirmForm card={card} method={method} courtesy={false} action={action} onResult={onResult} />
            {onSwitch ? <Button variant="outline" size="lg" block onPress={onSwitch}>Trocar carteirinha</Button> : null}
            <Button variant="secondary" size="lg" block onPress={onBack}>Nova consulta</Button>
          </ActionCard>
        }
      />
    );
  }
  const firstDenied = card.offers.find((o) => !o.verdict.ok)?.verdict;
  const denial = !refused && firstDenied && !firstDenied.ok ? firstDenied : null;
  const reason = refused ? card.problems[0]! : (denial?.reason ?? "promocao_encerrada");
  const photo = refused && reason === "foto_pendente" && card.missingPhoto ? missingPhotoText(card.missingPhoto, clientTerms(card.clientKind).org) : null;
  const canWaive = refused && card.courtesy !== null && usable;

  return (
    <VerdictSplit
      tone="red"
      verdict={
        <Refusal reason={reason} {...(photo ? { text: photo } : {})} nextAt={denial?.nextAt ?? null} detail={denial?.detail ?? null} timeZone={card.timeZone}
          extra={!refused && !denial ? <p className="text-body-md">A loja não tem oferta ativa para esta {clientTerms(card.clientKind).org} agora.</p> : null} />
      }
      who={who}
      actions={
        <ActionCard tone="red" title="O que fazer">
          {photo ? (
            <dl className="flex flex-col gap-2 text-body-md">
              <div><dt className="text-label-md font-semibold text-subtle-foreground">Diga à pessoa</dt><dd>“{photo.say}”</dd></div>
              <div><dt className="text-label-md font-semibold text-subtle-foreground">Próximo passo</dt><dd>{photo.next}</dd></div>
            </dl>
          ) : null}
          {canWaive && !courtesy ? <Button variant="outline" size="lg" block onPress={() => setCourtesy(true)}>Conceder cortesia única</Button> : null}
          {canWaive && courtesy ? <ConfirmForm card={card} method={method} courtesy action={action} onResult={onResult} /> : null}
          {onSwitch ? <Button variant="outline" size="lg" block onPress={onSwitch}>Trocar carteirinha</Button> : null}
          <Button variant={canWaive ? "secondary" : "primary"} size="counter" onPress={onBack}>Nova consulta</Button>
        </ActionCard>
      }
    />
  );
}

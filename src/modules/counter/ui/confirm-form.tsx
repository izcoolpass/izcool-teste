"use client";

import { TrendingUp } from "lucide-react";
import { useActionState, useEffect, useState, useTransition } from "react";
import { clientTerms } from "@/shared/domain/client-terms";
import { Button } from "@/shared/ui/button";
import { Checkbox } from "@/shared/ui/checkbox";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { MaskedField } from "@/shared/ui/masked-field";
import { withNetworkGuard } from "@/shared/ui/network-guard";
import { OfferTypeTag } from "@/shared/ui/offer-type-badge";
import type { LookupCardView } from "../application/counter";
import type { Method, UseResult } from "../application/ports";
import { signalNetworkDown } from "./network-down";

const CONFIRM_OFFLINE = "Sem conexão. Confira em Registros se o uso entrou antes de tentar de novo.";

export type ConfirmAction = (state: FormState, data: FormData) => Promise<FormState>;

/** Which offer the attendant is about to apply: every one that is OK for this card, the first by default. */
function OfferChoice({ card, value, onChange }: { card: LookupCardView; value: string; onChange: (id: string) => void }) {
  return (
    <fieldset className="flex flex-col gap-2 rounded-card bg-subtle p-3 ring-1 ring-border">
      <legend className="px-1 text-label-md text-subtle-foreground">{card.offers.length > 1 ? "Escolha o benefício" : "Benefício"}</legend>
      {card.offers.map((o) => (
        <label key={o.benefitId} className={`flex min-h-11 items-start gap-3 rounded-card p-3 ring-1 ring-border has-checked:ring-2 has-checked:ring-approved ${o.verdict.ok ? "cursor-pointer bg-card" : "text-subtle-foreground"}`}>
          <input type="radio" name="benefitId" value={o.benefitId} checked={value === o.benefitId} disabled={!o.verdict.ok} onChange={() => onChange(o.benefitId)} className="mt-1 size-5 accent-approved" />
          <span className="flex min-w-0 flex-col items-start gap-1">
            <OfferTypeTag type={o.offerType} label={o.typeLabel} />
            <span className="text-title-md">{o.discountText} · {o.title}</span>
            <span className="text-body-md text-subtle-foreground">{o.rulesText}</span>
            {o.note ? <span className="flex items-center gap-1.5 text-label-md text-approved"><TrendingUp aria-hidden className="size-4 shrink-0" />{o.note}</span> : null}
            {o.verdict.ok ? null : <span className="text-label-md text-denied">Não vale agora</span>}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** The second step (US8.3): confirm the use with the photo checked (a courtesy for a card without one has nothing to check, D183) and, when it applies, the purchase. */
export function ConfirmForm({ card, method, courtesy, action, onResult }: { card: LookupCardView; method: Method; courtesy: boolean; action: ConfirmAction; onResult: (use: UseResult) => void }) {
  const first = card.offers.find((o) => o.verdict.ok)?.benefitId ?? "";
  const [benefit, setBenefit] = useState(first);
  const [guarded] = useState(() => signalNetworkDown(withNetworkGuard(action, CONFIRM_OFFLINE)));
  const [state, submit, pending] = useActionState(guarded, null);
  const [, startTransition] = useTransition();
  useEffect(() => {
    if (state?.success) onResult(state.data as UseResult);
  }, [state, onResult]);
  const real = card.valueMode === "real";

  return (
    <form onSubmit={keepFormSubmit(submit, startTransition)} className="flex flex-col gap-4">
      <input type="hidden" name="memberId" value={card.memberId} />
      <input type="hidden" name="method" value={method} />
      {courtesy ? <input type="hidden" name="courtesy" value="on" /> : null}
      <OfferChoice card={card} value={benefit} onChange={setBenefit} />
      <div className="flex flex-col gap-3">
        <MaskedField mask="brl" name="purchase" label="Valor da compra (R$)" optional={!real} errors={fieldErrors(state, "purchase")}
          description={real ? `A ${clientTerms(card.clientKind).org} pede o valor real para calcular o desconto.` : "Opcional. Sem valor, a economia é estimada pelo ticket médio da loja."} />
        {courtesy && card.missingPhoto ? null : (
          <div>
            <Checkbox name="photoChecked" value="on">Conferi o rosto com a foto</Checkbox>
            {fieldErrors(state, "photoChecked")?.map((e) => <p key={e} role="alert" className="mt-1 text-label-sm text-denied">{e}</p>)}
          </div>
        )}
      </div>
      <FormError state={state} title="Não foi possível registrar" />
      <Button type="submit" variant="approved" size="counter" loading={pending} isDisabled={benefit === ""}>
        {courtesy ? "Conceder cortesia e registrar" : "Confirmar uso"}
      </Button>
    </form>
  );
}

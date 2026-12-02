"use client";

import { useState } from "react";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { MaskedField } from "@/shared/ui/masked-field";
import type { OfflineMember, OfflineOffer } from "../application/offline";
import { parsePurchase } from "../domain/savings";
import type { NewUse } from "./use-offline-counter";

const KIND: Record<OfflineMember["k"], string> = { student: "Aluno", employee: "Funcionário" };

/** "2026-12-31" -> "31/12/2026"; null means the card has no end date. */
export const validityText = (v: string | null): string => (v ? v.split("-").reverse().join("/") : "sem data de validade");

/** A member found in the offline list: first name, kind, validity, the offers that fit and the pending registration. */
export function OfflineFound({ code, member, offers, today, canRegister, onRegister, onBack }: { code: string; member: OfflineMember; offers: OfflineOffer[]; today: string; canRegister: boolean; onRegister: (use: NewUse) => Promise<boolean>; onBack: () => void }) {
  const [benefit, setBenefit] = useState(offers[0]?.benefitId ?? "");
  const [purchase, setPurchase] = useState("");
  const [saving, setSaving] = useState(false);
  const expired = member.v !== null && member.v < today;
  const cents = parsePurchase(purchase);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (cents === "invalid") return;
    setSaving(true);
    const done = await onRegister({ code, benefitId: benefit, ...(cents === null ? {} : { purchaseCents: cents }) });
    setSaving(false);
    if (done) onBack();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="rounded-card bg-card p-4 ring-1 ring-card-ring">
        <h1 className="text-headline-md">{member.n}</h1>
        <p className="text-body-md text-muted-foreground">{KIND[member.k]} · válida até {validityText(member.v)} · {code}</p>
      </div>
      {expired ? <Alert tone="danger" title="Carteirinha vencida">Não registre o uso. Confira com a internet quando ela voltar.</Alert> : null}
      {!expired && offers.length === 0 ? <Alert tone="warning" title="Nenhum benefício disponível offline para esta pessoa" /> : null}
      {offers.length > 0 && !expired ? (
        <>
          <fieldset className="flex flex-col gap-2 rounded-card bg-subtle p-3 ring-1 ring-border">
            <legend className="px-1 text-label-md text-subtle-foreground">Benefício</legend>
            {offers.map((o) => (
              <label key={o.benefitId} className="flex min-h-11 cursor-pointer items-start gap-3 p-2">
                <input type="radio" name="benefitId" value={o.benefitId} checked={benefit === o.benefitId} onChange={() => setBenefit(o.benefitId)} className="mt-1 size-5 accent-approved" />
                <span className="flex flex-col">
                  <span className="text-title-md">{o.discountText} · {o.title}</span>
                  <span className="text-body-md text-subtle-foreground">{o.rulesText}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <MaskedField mask="brl" name="purchase" label="Valor da compra (R$)" optional onValueChange={setPurchase} errors={cents === "invalid" ? ["Valor inválido."] : undefined} />
          <Button type="submit" variant="approved" size="counter" loading={saving} isDisabled={!canRegister || benefit === "" || cents === "invalid"}>Registrar uso (pendente)</Button>
          {canRegister ? null : <p role="alert" className="text-body-md font-semibold text-denied">Conecte-se à internet para continuar.</p>}
        </>
      ) : null}
      <Button variant="secondary" onPress={onBack}>Nova consulta</Button>
    </form>
  );
}

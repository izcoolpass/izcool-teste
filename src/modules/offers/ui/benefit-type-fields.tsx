"use client";

import { Checkbox } from "@/shared/ui/checkbox";
import { MaskedField } from "@/shared/ui/masked-field";
import { TextField } from "@/shared/ui/text-field";
import {
  PROGRESSIVE_MAX_EVERY, PROGRESSIVE_MIN_EVERY, STOCK_MAX, WINBACK_MAX_DAYS, WINBACK_MIN_DAYS, type DiscountType, type OfferType,
} from "../domain/types";

type Errors = (field: string) => string[] | undefined;

export interface TypeDefaults {
  max: string;
  winback: string;
  every: string;
  bigger: string;
  notify: boolean;
}

/** D149 — the fields that belong to one type only: shown for that type and not sent for the others. */
export function TypeFields({ type, discount, defaults, errors }: { type: OfferType; discount: DiscountType; defaults: TypeDefaults; errors: Errors }) {
  switch (type) {
    case "estoque_limitado":
      return (
        <TextField name="maxRedemptions" label="Quantos usos tem a oferta" inputMode="numeric" defaultValue={defaults.max} errors={errors("maxRedemptions")}
          description={`De 1 a ${STOCK_MAX.toLocaleString("pt-BR")}. Quando acabar, a oferta deixa de valer. Um uso cancelado devolve a unidade.`} />
      );
    case "reconquista":
      return (
        <TextField name="winbackDays" label="Dias sem usar a loja" inputMode="numeric" defaultValue={defaults.winback} errors={errors("winbackDays")}
          description={`De ${WINBACK_MIN_DAYS} a ${WINBACK_MAX_DAYS}. Vale para quem já usou a loja e não volta há esse tempo ou mais.`} />
      );
    case "horario_morto":
      return (
        <Checkbox name="notifyMembers" value="on" defaultSelected={defaults.notify} description="Quem ativou os avisos recebe uma notificação quando a oferta for publicada.">
          Avisar os membros quando publicar
        </Checkbox>
      );
    case "progressiva":
      return (
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField name="progressiveEvery" label="A cada quantos usos" inputMode="numeric" defaultValue={defaults.every} errors={errors("progressiveEvery")}
            description={`De ${PROGRESSIVE_MIN_EVERY} a ${PROGRESSIVE_MAX_EVERY}. O uso que completa essa conta ganha o desconto maior.`} />
          {discount === "fixed" ? (
            <MaskedField key={discount} mask="brl" name="progressiveDiscountValue" label="Desconto maior (R$)" defaultValue={defaults.bigger} errors={errors("progressiveDiscountValue")} description="Precisa ser maior que o desconto normal." />
          ) : (
            <TextField key={discount} name="progressiveDiscountValue" label="Desconto maior (%)" inputMode="decimal" defaultValue={defaults.bigger} errors={errors("progressiveDiscountValue")} description="Precisa ser maior que o desconto normal." />
          )}
        </div>
      );
    default:
      return null;
  }
}

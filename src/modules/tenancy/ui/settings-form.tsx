"use client";

import { startTransition, useActionState, useState, type FormEvent, type ReactNode } from "react";
import { Form } from "react-aria-components";
import type { ClientTerms } from "@/shared/domain/client-terms";
import { formatBrPhone } from "@/shared/domain/phone";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Card, CardHeader } from "@/shared/ui/card";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { MaskedField } from "@/shared/ui/masked-field";
import { MemberCard } from "@/shared/ui/member-card";
import { Radio, RadioGroup } from "@/shared/ui/radio";
import { SelectField } from "@/shared/ui/select-field";
import { brandContrast, type ValueCaptureMode } from "../domain/settings";
import { BrandColorField } from "./brand-color-field";

// A cap above the platform maximum stays listed (and selected), so saving another setting never lowers it silently.
const weeklyCapOptions = (max: number, current: number) => [
  ...Array.from({ length: max + 1 }, (_, n) => ({ value: String(n), label: n === 1 ? "1 aviso" : `${n} avisos` })),
  ...(current > max ? [{ value: String(current), label: `${current} avisos (acima do teto, vale ${max})` }] : []),
];

type Action = (state: FormState, data: FormData) => Promise<FormState>;

export interface SettingsFormProps {
  school: { name: string; prefix: string; logoUrl: string | null };
  initial: { brandColor: string; valueCaptureMode: ValueCaptureMode; whatsapp: string | null; weeklyPushCap: number };
  action: Action;
  /** The office sees the page; only the coordination edits it. */
  readOnly: boolean;
  /** The logo card (its own form: forms cannot nest). */
  logo: ReactNode;
  /** D143: the words of the client's kind. */
  terms: ClientTerms;
  /** D155: the platform's ceiling for the weekly cap, and whether the super admin locked the school's value. */
  pushCap?: { max: number; locked: boolean };
}

/** Stitch 18 (layout only, D69) — the card settings with a live preview of the real card. */
export function SettingsForm({ school, initial, action, readOnly, logo, terms: t, pushCap = { max: 7, locked: false } }: SettingsFormProps) {
  const [state, submit, pending] = useActionState(action, null);
  const [color, setColor] = useState(initial.brandColor);
  const previewColor = (brandContrast(color) ?? 0) >= 3 ? color : initial.brandColor;
  // Sent by hand, not with `<form action>`: React resets the form after an action, and the react-aria color
  // field answers the reset with the value it was born with, so the screen went back to the old color.
  const send = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => submit(data));
  };

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="flex flex-col gap-6">
        <Card aria-labelledby="carteirinha">
          <CardHeader id="carteirinha" title="Carteirinha" description={`Como a ${t.org} aparece na carteirinha e para as lojas parceiras.`} />
          <div className="mt-5">{logo}</div>
        </Card>
        <Form onSubmit={send} className="flex flex-col gap-6">
          <FormError state={state} title="Não foi possível salvar" />
          <Card aria-labelledby="cor">
            <CardHeader id="cor" title="Cor" />
            <div className="mt-4">
              <BrandColorField value={color} onChange={setColor} errors={fieldErrors(state, "brandColor")} disabled={readOnly} terms={t} />
            </div>
          </Card>
          <Card aria-labelledby="economia">
            <CardHeader id="economia" title={`Economia do ${t.student}`} description={`Como cada validação no balcão registra quanto o ${t.student} economizou.`} />
            <RadioGroup name="valueCaptureMode" label="Registro do valor" defaultValue={initial.valueCaptureMode} isDisabled={readOnly} errors={fieldErrors(state, "valueCaptureMode")} className="mt-4">
              <Radio value="estimated">
                <strong className="font-semibold">Estimado (recomendado).</strong> O atendente não digita nada: a economia é calculada pelo ticket médio da loja.
              </Radio>
              <Radio value="real">
                <strong className="font-semibold">Valor real.</strong> O atendente digita o valor da compra em cada validação. Mais exato, com um passo a mais no caixa.
              </Radio>
            </RadioGroup>
          </Card>
          <Card aria-labelledby="avisos">
            <CardHeader id="avisos" title="Avisos de promoções" description={`Quantas ofertas novas das lojas parceiras chegam por aviso no celular de cada ${t.student}, somando todas as lojas. 0 desliga os avisos de ofertas; as ofertas continuam no catálogo.`} />
            <SelectField
              name="weeklyPushCap"
              label="Avisos de promoções por semana, por pessoa"
              defaultValue={String(initial.weeklyPushCap)}
              options={weeklyCapOptions(pushCap.max, initial.weeklyPushCap)}
              isDisabled={readOnly || pushCap.locked}
              description={pushCap.locked ? "A plataforma definiu este limite para a sua conta. Para mudar, fale com o suporte." : `No máximo ${pushCap.max} por semana, o teto da plataforma.`}
              errors={fieldErrors(state, "weeklyPushCap")}
              className="mt-4 max-w-xs"
            />
          </Card>
          <Card aria-labelledby="contato">
            <CardHeader id="contato" title="Contato" />
            <MaskedField
              mask="phone"
              name="whatsapp"
              label={`WhatsApp ${t.ofAdmin}`}
              optional
              defaultValue={initial.whatsapp ? formatBrPhone(initial.whatsapp) : ""}
              description={`Aparece na carteirinha como “Falar com a ${t.org}”. Nunca mostramos o celular de ${t.students}.`}
              isDisabled={readOnly}
              errors={fieldErrors(state, "whatsapp")}
              className="mt-4 max-w-xs"
            />
          </Card>
          {state?.success ? <Alert tone="success" title="Configurações salvas">A carteirinha de todos os {t.students} já usa as novas configurações.</Alert> : null}
          {readOnly ? null : (
            <div className="flex justify-end">
              <Button type="submit" size="lg" loading={pending}>
                Salvar configurações
              </Button>
            </div>
          )}
        </Form>
      </div>
      <aside aria-label="Prévia da carteirinha" className="flex flex-col gap-3 lg:sticky lg:top-10">
        <p className="text-label-sm font-semibold text-muted-foreground">Prévia da carteirinha</p>
        <MemberCard
          school={{ name: school.name, accentColor: previewColor, logoUrl: school.logoUrl }}
          member={{ fullName: `Nome do ${t.Student}`, roleLabel: t.Student, memberCode: `${school.prefix}-7K3QX`, maskedCpf: "***.456.789-**", validUntil: "31/12/2027" }}
          status="active"
        />
      </aside>
    </div>
  );
}

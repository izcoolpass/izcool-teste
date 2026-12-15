"use client";

import { Mail, MessageCircle } from "lucide-react";
import { useActionState } from "react";
import { Form } from "react-aria-components";
import { Button } from "@/shared/ui/button";
import { Checkbox } from "@/shared/ui/checkbox";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { TextField } from "@/shared/ui/text-field";
import { TextareaField } from "@/shared/ui/textarea-field";
import { Balloon, ZecaAvatar } from "./mocks-card";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** The page after a send: Zeca confirms (the only Zeca of the page). */
function Sent({ home, demo }: { home: string; demo: string }) {
  return (
    <div role="status" className="flex w-full flex-col items-center gap-6 rounded-[1.75rem] bg-card p-6 text-center shadow-md ring-1 ring-card-ring md:max-w-180 md:p-12">
      <ZecaAvatar size={120} className="md:size-37" />
      <Balloon kicker="Zeca conferiu" check title="Mensagem enviada" className="w-full text-left">
        Recebemos o seu contato. Vamos responder pelo e-mail ou pelo WhatsApp que você informou.
      </Balloon>
      <div className="flex w-full flex-col gap-3 md:w-auto md:flex-row">
        <a href={home} className="inline-flex h-13 items-center justify-center rounded-control bg-brand px-6.5 font-display font-bold text-brand-foreground no-underline">Voltar ao início</a>
        <a href={demo} className="inline-flex h-13 items-center justify-center rounded-control border-[1.5px] border-border-strong px-6.5 font-display font-bold text-foreground no-underline">Ver demonstração</a>
      </div>
    </div>
  );
}

/** "Quero na minha escola ou empresa": validated on the server, with a honeypot and a consent box. */
export function ContactForm({ action, home, demo }: { action: Action; home: string; demo: string }) {
  const [state, submit, pending] = useActionState(action, null);
  if (state?.success) return <Sent home={home} demo={demo} />;
  return (
    <Form action={submit} onSubmit={keepFormSubmit(submit)} aria-labelledby="form-title" className="flex w-full flex-col gap-5 rounded-[1.75rem] bg-card p-5 shadow-md ring-1 ring-card-ring md:max-w-180 md:p-10">
      <h2 id="form-title" className="font-display text-[22px] leading-7 font-bold md:text-[26px] md:leading-8">Fale com a gente</h2>
      <FormError state={state} title="Não foi possível enviar" />
      <div className="grid gap-4 md:grid-cols-2 md:gap-5">
        <TextField name="name" label="Nome" placeholder="Seu nome" autoComplete="name" size="lg" errors={fieldErrors(state, "name")} />
        <TextField name="school" label="Instituição" placeholder="Nome da escola ou da empresa" autoComplete="organization" size="lg" errors={fieldErrors(state, "school")} />
        <TextField name="city" label="Cidade" placeholder="Cidade e estado" autoComplete="address-level2" size="lg" errors={fieldErrors(state, "city")} />
        <TextField name="email" type="email" label="E-mail" placeholder="voce@instituicao.com.br" autoComplete="email" spellCheck="false" size="lg" leadingIcon={<Mail />} errors={fieldErrors(state, "email")} />
        <TextField name="whatsapp" type="tel" inputMode="tel" label="WhatsApp" placeholder="(00) 00000-0000" autoComplete="tel" size="lg" leadingIcon={<MessageCircle />} errors={fieldErrors(state, "whatsapp")} />
      </div>
      <TextareaField name="message" label="Mensagem" optional rows={4} maxLength={1000} placeholder="Quantas pessoas a instituição tem? Quer ver uma demonstração?" errors={fieldErrors(state, "message")} />
      {/* Honeypot: people never see or reach it; a bot that fills it is told it worked and nothing is sent. */}
      <div aria-hidden className="sr-only">
        <label>
          Não preencha este campo
          <input name="website" type="text" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      <div className="flex flex-col gap-1">
        <Checkbox name="consent">Concordo em receber contato sobre o Izcool pass por e-mail e WhatsApp.</Checkbox>
        {fieldErrors(state, "consent")?.map((e) => (
          <p key={e} role="alert" className="pl-7.5 text-sm text-denied">{e}</p>
        ))}
      </div>
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <p className="text-[13px] text-muted-foreground">Seus dados são usados só para responder a este contato.</p>
        <Button type="submit" size="lg" loading={pending} className="max-md:w-full">Enviar mensagem</Button>
      </div>
    </Form>
  );
}

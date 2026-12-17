"use client";

import { Network } from "lucide-react";
import { useActionState, useState } from "react";
import { Form } from "react-aria-components";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Card, CardHeader } from "@/shared/ui/card";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { TextField } from "@/shared/ui/text-field";
import { slugify } from "../domain/network";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** D146: the network and its first administrator in one submit. */
export function NetworkForm({ action }: { action: Action }) {
  const [state, submit, pending] = useActionState(action, null);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState<string | null>(null);
  const err = (field: string) => fieldErrors(state, field);

  return (
    <Form action={submit} onSubmit={keepFormSubmit(submit)} className="flex flex-col gap-6">
      <FormError state={state} title="Não foi possível cadastrar a rede" />
      <Card>
        <CardHeader title="Dados da rede" description="O nome aparece para as administradoras e nas telas da rede." />
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <TextField name="name" label="Nome" value={name} onChange={setName} errors={err("name")} />
          <TextField
            name="slug"
            label="Identificador"
            description="Usado em endereços. Letras minúsculas, números e hífens."
            value={slug ?? slugify(name)}
            onChange={setSlug}
            errors={err("slug")}
          />
        </div>
      </Card>
      <Card>
        <CardHeader title="Primeira pessoa administradora" description="Quem acompanha as instituições da rede." />
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <TextField name="adminName" label="Nome completo" autoComplete="off" errors={err("adminName")} />
          <TextField name="adminEmail" type="email" label="E-mail" autoComplete="off" spellCheck="false" errors={err("adminEmail")} />
        </div>
      </Card>
      <Alert tone="info" title="O convite vai direto para o e-mail da administradora">
        Ninguém vê nem copia o link. Se a pessoa já tem conta, ela só recebe o acesso depois de aceitar o convite. Depois de cadastrar, você liga as instituições à rede ao criar ou editar cada uma.
      </Alert>
      <div className="flex justify-end">
        <Button type="submit" size="lg" loading={pending}>
          <Network aria-hidden />
          Cadastrar rede e convidar a administradora
        </Button>
      </div>
    </Form>
  );
}

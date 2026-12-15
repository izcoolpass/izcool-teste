"use client";

import { Save } from "lucide-react";
import { useActionState } from "react";
import { Form } from "react-aria-components";
import { Button } from "@/shared/ui/button";
import { withSuccessToast } from "@/shared/ui/action-toast";
import { fieldErrors, FormError } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { TextareaField } from "@/shared/ui/textarea-field";
import { TextField } from "@/shared/ui/text-field";
import { saveSectionAction } from "../actions";

export interface SectionField {
  key: string;
  label: string;
  max: number;
  kind: "title" | "line" | "text" | "email" | "phone";
  help?: string | undefined;
  /** What the site shows now: the saved text, or the default when nothing was saved. */
  value: string;
}

const save = withSuccessToast(saveSectionAction, "Texto salvo. O site já mostra a mudança.");

/** One section of text fields saved together. A blank field goes back to the default. */
export function SectionForm({ fields, revision }: { fields: readonly SectionField[]; revision: number }) {
  const [state, send, pending] = useActionState(save, null);
  return (
    <Form action={send} onSubmit={keepFormSubmit(send)} className="flex flex-col gap-4">
      <input type="hidden" name="revision" value={revision} />
      <FormError state={state} title="Não foi possível salvar" />
      {fields.map((f) => {
        const common = { name: f.key, label: f.label, defaultValue: f.value, errors: fieldErrors(state, f.key), maxLength: f.max, description: f.help };
        return f.kind === "title" || f.kind === "text" ? (
          <TextareaField key={f.key} {...common} rows={f.kind === "title" ? 3 : 4} optional />
        ) : (
          <TextField key={f.key} {...common} type={f.kind === "email" ? "email" : f.kind === "phone" ? "tel" : "text"} optional />
        );
      })}
      <div>
        <Button type="submit" variant="primary" loading={pending}>
          <Save aria-hidden />
          Salvar
        </Button>
      </div>
    </Form>
  );
}

"use client";

import { LogoUpload } from "@/shared/ui/logo-upload";
import type { ClientTerms } from "@/shared/domain/client-terms";
import type { FormState } from "@/shared/ui/form-status";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

const copyFor = (t: ClientTerms) => ({
  title: `Logo da ${t.org}`,
  help: "PNG, JPG ou WebP com fundo transparente, até 2 MB. O logo aparece inteiro, num quadrado branco.",
  alt: `Logo atual da ${t.org}`,
  updated: "A carteirinha já mostra o logo novo.",
});

/** D91 — the school logo (the card shows it on a white tile). */
export function LogoForm({ logoUrl, upload, remove, disabled, note, terms }: { logoUrl: string | null; upload: Action; remove: Action; disabled: boolean; note?: string; terms: ClientTerms }) {
  return <LogoUpload logoUrl={logoUrl} upload={upload} remove={remove} disabled={disabled} copy={copyFor(terms)} note={note} />;
}

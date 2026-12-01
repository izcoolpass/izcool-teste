"use client";

import { QrCode } from "lucide-react";
import type { Route } from "next";
import { type ReactNode, useActionState, useState } from "react";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { ButtonLink } from "@/shared/ui/button-link";
import { FormError, type FormState } from "@/shared/ui/form-status";
import type { Result } from "@/shared/kernel/result";
import type { EnrollmentStart } from "../application/ports";
import { CodeForm } from "./code-form";
import { codesOf } from "./codes-of";
import { enrollStep } from "./enroll-step";
import { RecoveryCodesPanel } from "./recovery-codes-panel";

type StartAction = (state: Result<EnrollmentStart> | null, data: FormData) => Promise<Result<EnrollmentStart> | null>;
type ConfirmAction = (state: FormState, data: FormData) => Promise<FormState>;

/**
 * Three steps on one page: ask for the QR code, confirm with the first code, keep the recovery codes.
 * The page always renders this same component, even when the factor is already active (`alreadyActive`),
 * so its state (the codes shown once) survives the re-render that follows the first verification.
 */
/** `intro` (D154): shown only before the QR code is generated, so the guide does not crowd the scan step. */
export function EnrollFlow({ start, confirm, doneHref, alreadyActive = false, intro }: { start: StartAction; confirm: ConfirmAction; doneHref: string; alreadyActive?: boolean; intro?: ReactNode }) {
  const [started, begin, starting] = useActionState(start, null);
  const [codes, setCodes] = useState<readonly string[] | null>(null);
  const step = enrollStep({ hasCodes: Boolean(codes), hasQr: Boolean(started?.success), alreadyActive });

  if (step === "codes" && codes) return <RecoveryCodesPanel codes={codes} doneHref={doneHref} />;

  if (step === "active") {
    return (
      <div className="flex flex-col gap-4">
        <Alert tone="success" title="Verificação em duas etapas ativa">Sua conta já está protegida pelo app autenticador.</Alert>
        <ButtonLink href={doneHref as Route} size="lg" block>
          Ir para o painel
        </ButtonLink>
      </div>
    );
  }

  if (step === "start" || !started?.success) {
    return (
      <form action={begin} className="flex flex-col gap-4">
        {intro}
        <FormError state={started} />
        <Button type="submit" size="lg" block loading={starting}>
          <QrCode aria-hidden />
          Gerar QR code
        </Button>
      </form>
    );
  }

  const { factorId, qrSrc, secret } = started.data;
  return (
    <div className="flex flex-col gap-5">
      <ol className="flex list-decimal flex-col gap-1 pl-5 text-body-md text-muted-foreground">
        <li>Abra um app autenticador (Google Authenticator, Microsoft Authenticator, 1Password).</li>
        <li>Escaneie o QR code ou digite a chave abaixo.</li>
        <li>Digite o código de 6 dígitos que o app mostrar.</li>
      </ol>
      {/* A data URI built from Auth's own response, rendered as an image and never as markup. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={qrSrc} alt="QR code para cadastrar o app autenticador" width={192} height={192} className="size-48 self-center rounded-card border border-border bg-white p-2" />
      <p className="text-body-md">
        Chave para digitar à mão: <code className="font-mono font-semibold break-all select-all">{secret}</code>
      </p>
      <CodeForm action={confirm} label="Código de 6 dígitos" submitLabel="Ativar verificação" hidden={{ factorId }} onSuccess={(data) => setCodes(codesOf(data))} />
    </div>
  );
}

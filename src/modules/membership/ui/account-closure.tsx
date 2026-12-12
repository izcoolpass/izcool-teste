import { Alert } from "@/shared/ui/alert";
import { formatDateTimeShort } from "@/shared/ui/format";
import type { FormState } from "@/shared/ui/form-status";
import type { ClosureStatus } from "../application/account-closure";
import { AccountClosureForm } from "./account-closure-form";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** D161 — never sent: the form. Sent: when, and either when it can go again or the form to send it again. */
export function AccountClosure({ status, name, email, action }: { status: Pick<ClosureStatus, "lastRequestedAt" | "nextAllowedAt">; name: string; email: string; action: Action }) {
  const { lastRequestedAt, nextAllowedAt } = status;
  return (
    <div className="flex flex-col gap-4">
      {lastRequestedAt ? (
        <Alert tone="info" title={`Pedido enviado em ${formatDateTimeShort(lastRequestedAt)}.`}>
          A equipe da izcool vai entrar em contato pelo e-mail ou telefone informados.
          {nextAllowedAt ? ` Você pode enviar outro pedido a partir de ${formatDateTimeShort(nextAllowedAt)}.` : null}
        </Alert>
      ) : null}
      {nextAllowedAt ? null : <AccountClosureForm name={name} email={email} again={lastRequestedAt !== null} action={action} />}
    </div>
  );
}

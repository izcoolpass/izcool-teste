import { Alert } from "@/shared/ui/alert";
import { formatDateTimeShort } from "@/shared/ui/format";
import type { FormState } from "@/shared/ui/form-status";
import type { ClosureStatus } from "../application/account-closure";
import { AccountClosureForm } from "./account-closure-form";
import { WithdrawClosureButton } from "./withdraw-closure-button";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** D161/D163 — an open request: when it was sent and the way to take it back. None open: the form, or when the next one may go out. */
export function AccountClosure({ status, name, email, action, withdraw }: {
  status: Pick<ClosureStatus, "openSince" | "nextAllowedAt">;
  name: string;
  email: string;
  action: Action;
  withdraw: () => Promise<FormState>;
}) {
  if (status.openSince) {
    return (
      <div className="flex flex-col gap-4">
        <Alert tone="info" title={`Pedido enviado em ${formatDateTimeShort(status.openSince)}.`}>
          A equipe da izcool vai entrar em contato pelo e-mail ou telefone informados. Até lá, a sua conta continua ativa.
        </Alert>
        <WithdrawClosureButton action={withdraw} />
      </div>
    );
  }
  if (status.nextAllowedAt) {
    return (
      <Alert tone="info" title="O seu último pedido foi há menos de 24 horas.">
        Você pode enviar outro pedido a partir de {formatDateTimeShort(status.nextAllowedAt)}.
      </Alert>
    );
  }
  return <AccountClosureForm name={name} email={email} action={action} />;
}

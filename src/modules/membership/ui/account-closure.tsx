import { Alert } from "@/shared/ui/alert";
import { formatDateTimeShort } from "@/shared/ui/format";
import type { FormState } from "@/shared/ui/form-status";
import type { ClosureStatus } from "../application/account-closure";
import { AccountClosureForm } from "./account-closure-form";
import { WithdrawClosureButton } from "./withdraw-closure-button";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** D161/D163 — an open request: when it was sent and the way to take it back. None open: the form, or when the next one may go out. */
export function AccountClosure({ status, soleOf, name, email, action, withdraw }: {
  status: Pick<ClosureStatus, "openSince" | "nextAllowedAt">;
  /** D179 — one sentence per institution, store or network only this person is in charge of; empty when there is somebody else. */
  soleOf: readonly string[];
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
        <SoleInCharge notes={soleOf} />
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
  return (
    <div className="flex flex-col gap-4">
      <SoleInCharge notes={soleOf} />
      <AccountClosureForm name={name} email={email} action={action} />
    </div>
  );
}

/** D179 — said before the request, not after: it can be sent, but it cannot be concluded while nobody else is in charge (D163). */
function SoleInCharge({ notes }: { notes: readonly string[] }) {
  if (notes.length === 0) return null;
  return (
    <Alert tone="warning" title="Antes de encerrar, outra pessoa precisa assumir">
      <ul className="list-disc pl-5">{notes.map((note) => <li key={note}>{note}</li>)}</ul>
      <p className="mt-2">
        Você pode enviar o pedido agora. Na mensagem, escreva o nome e o e-mail de quem vai assumir, ou diga que o contrato vai terminar. A equipe da izcool adiciona essa pessoa, e a sua conta só é encerrada depois que ela tiver acesso.
      </p>
    </Alert>
  );
}

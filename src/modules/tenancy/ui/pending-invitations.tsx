import { SubmitForm } from "@/modules/identity";
import { Badge } from "@/shared/ui/badge";
import type { FormState } from "@/shared/ui/form-status";
import { formatDate } from "@/shared/ui/format";
import { CancelInviteDialog } from "./network-dialogs";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** The shape of `PendingRoleInvitation` this list needs. */
export interface PendingInvitationRow {
  id: string;
  accountId: string;
  fullName: string;
  email: string;
  expiresAt: string;
  expired: boolean;
}

/** D175 — invitations to an existing account, waiting for the answer. Shared by the network, institution and store pages; the actions come from the route. */
export function PendingInvitations({ scope, scopeId, invitations, resend, cancel }: {
  scope: "network" | "school" | "partner";
  scopeId: string;
  invitations: readonly PendingInvitationRow[];
  resend: Action;
  cancel: Action;
}) {
  if (invitations.length === 0) return null;
  return (
    <section aria-labelledby={`convites-${scope}`} className="mt-4 border-t border-border pt-4">
      <h3 id={`convites-${scope}`} className="text-label-lg font-semibold">Convites aguardando resposta</h3>
      <ul className="mt-2 flex flex-col divide-y divide-border">
        {invitations.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="font-semibold">{i.fullName}</p>
              <p className="truncate text-body-md text-muted-foreground">{i.email}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {i.expired ? <Badge tone="danger">Convite vencido</Badge> : <Badge tone="warning">Aguardando aceite até {formatDate(i.expiresAt).slice(0, 5)}</Badge>}
              <SubmitForm action={resend} fields={{ invitationId: i.id, scope, scopeId }} label="Reenviar convite" variant="secondary" size="sm" block={false} successMessage="Convite reenviado." />
              <CancelInviteDialog scope={scope} scopeId={scopeId} accountId={i.accountId} fullName={i.fullName} action={cancel} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

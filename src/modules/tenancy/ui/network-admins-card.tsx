import type { ReactNode } from "react";
import { SubmitForm } from "@/modules/identity";
import { Badge } from "@/shared/ui/badge";
import { Card, CardHeader } from "@/shared/ui/card";
import type { FormState } from "@/shared/ui/form-status";
import type { InviteStatus, NetworkAdminRow } from "../application/read-models";
import { CoordinatorEmailDialog } from "./coordinator-email-dialog";
import { INVITE_LABEL } from "./invite-label";
import { AddNetworkAdminDialog, CancelInviteDialog, RemoveNetworkAdminDialog } from "./network-dialogs";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** D146 — the network's administrators with the invite state and the super admin's actions. Actions come from the route. */
export function NetworkAdminsCard({ networkId, admins, invites, actions, children }: {
  networkId: string;
  admins: readonly NetworkAdminRow[];
  invites: ReadonlyMap<string, InviteStatus>;
  actions: { add: Action; remove: Action; resend: Action; correctEmail: Action; cancel: Action };
  /** The pending invitations (D175), listed after the people. */
  children?: ReactNode;
}) {
  return (
    <Card aria-labelledby="administradores">
      <CardHeader id="administradores" title="Administradores" description="O convite vai sempre para o e-mail da pessoa; o link nunca aparece aqui." action={<AddNetworkAdminDialog networkId={networkId} action={actions.add} />} />
      <ul className="mt-3 flex flex-col divide-y divide-border">
        {admins.map((a) => {
          const invited = a.accountStatus === "invited";
          const invite = invited ? invites.get(a.accountId) : undefined;
          return (
            <li key={a.accountId} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="font-semibold">{a.fullName}</p>
                <p className="truncate text-body-md text-muted-foreground">{a.email}</p>
                {invite?.lastError ? <p className="text-label-sm font-normal text-denied">{invite.lastError}</p> : null}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {a.accountStatus === "active" ? <Badge tone="success">Conta ativa</Badge> : null}
                {a.accountStatus === "suspended" ? <Badge tone="danger">Conta suspensa</Badge> : null}
                {invited ? <Badge tone={invite ? INVITE_LABEL[invite.status].tone : "warning"}>{invite ? INVITE_LABEL[invite.status].text : "Convite pendente"}</Badge> : null}
                {invited ? (
                  <SubmitForm action={actions.resend} fields={{ networkId, accountId: a.accountId }} label="Reenviar convite" variant="secondary" size="sm" block={false} successMessage="Convite colocado na fila de envio." />
                ) : null}
                {invited && a.otherRoles === 0 ? (
                  <CoordinatorEmailDialog schoolId={networkId} scopeField="networkId" accountId={a.accountId} fullName={a.fullName} email={a.email} action={actions.correctEmail} />
                ) : null}
                {invited ? (
                  <CancelInviteDialog scope="network" scopeId={networkId} accountId={a.accountId} fullName={a.fullName} action={actions.cancel} />
                ) : (
                  <RemoveNetworkAdminDialog networkId={networkId} accountId={a.accountId} fullName={a.fullName} action={actions.remove} />
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {children}
    </Card>
  );
}

import { MailCheck } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthHeading, requireSession, SubmitForm } from "@/modules/identity";
import { myRoleInvitations, ROLE_INVITATION_LABEL } from "@/modules/tenancy";
import { formatDate } from "@/shared/ui/format";
import { Alert } from "@/shared/ui/alert";
import { ButtonLink } from "@/shared/ui/button-link";
import { Card } from "@/shared/ui/card";
import { EmptyState } from "@/shared/ui/feedback";
import { acceptRoleInvitationAction, declineRoleInvitationAction } from "./actions";
import { DeclineInvitation } from "./decline-invitation";
import { SignedInAs } from "../signed-in-as";

export const metadata: Metadata = { title: "Convites" };

/** D175 — an administrator role offered to an account that already exists: nothing changes until the person accepts here. */
export default async function InvitationsPage() {
  const state = await requireSession();
  if (state.kind === "suspended") redirect("/acesso-negado?motivo=conta-suspensa");
  if (state.kind === "invited") redirect("/convite");

  const invitations = await myRoleInvitations({ accountId: state.claims.accountId });
  return (
    <>
      <AuthHeading title="Convites para você" description={invitations.length > 0 ? "Alguém quer dar a você um novo acesso." : undefined} />
      <SignedInAs email={state.context.account.email} />
      {invitations.length === 0 ? (
        <EmptyState
          icon={<MailCheck />}
          title="Nenhum convite pendente"
          reason="O convite pode ter vencido ou sido cancelado. Peça a quem convidou você para enviar outro."
          action={<ButtonLink href="/escolher-perfil" variant="secondary">Continuar</ButtonLink>}
        />
      ) : (
        <>
          <Alert tone="info" title="Nada muda até você aceitar">Seu acesso atual continua o mesmo. Se você recusar, o convite deixa de valer.</Alert>
          <ul className="flex flex-col gap-3">
            {invitations.map((i) => (
              <li key={i.id}>
                <Card aria-labelledby={`convite-${i.id}`}>
                  <h2 id={`convite-${i.id}`} className="text-title-md">{i.scopeName}</h2>
                  <p className="mt-1 text-body-md">{ROLE_INVITATION_LABEL(i.role, i.clientKind)}</p>
                  <p className="mt-1 text-body-md text-muted-foreground">Válido até {formatDate(i.expiresAt)}.</p>
                  <div className="mt-4 flex flex-col gap-2 sm:flex-row-reverse">
                    <SubmitForm action={acceptRoleInvitationAction} fields={{ invitationId: i.id }} label="Aceitar convite" />
                    <DeclineInvitation invitationId={i.id} scopeName={i.scopeName} action={declineRoleInvitationAction} />
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

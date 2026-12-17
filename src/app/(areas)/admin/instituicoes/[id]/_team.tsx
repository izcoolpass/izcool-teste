import { SubmitForm } from "@/modules/identity";
import { AddManagerDialog, CancelInviteDialog, CoordinatorEmailDialog, INVITE_LABEL, inviteStatuses, PendingInvitations, pendingRoleInvitations, type SchoolDetail } from "@/modules/tenancy";
import { clientTerms } from "@/shared/domain/client-terms";
import { Badge } from "@/shared/ui/badge";
import { Card, CardHeader } from "@/shared/ui/card";
import { addManagerAction, correctCoordinatorEmailAction, resendInviteAction, resendRoleInvitationAction, revokeInviteAction } from "../../actions";

/** The coordination and the office (RH in a company), with the state of each invite. */
export async function SchoolTeam({ accountId, school }: { accountId: string; school: SchoolDetail }) {
  const t = clientTerms(school.kind);
  const pending = await pendingRoleInvitations({ accountId }, "school", school.id);
  const invites = new Map((await inviteStatuses(school.staff.map((s) => s.accountId))).map((i) => [i.accountId, i]));
  return (
    <Card aria-labelledby="equipe">
      <CardHeader id="equipe" title={t.kind === "company" ? t.Staff : `${t.Admin} e ${t.staff}`} description="O convite vai sempre para o e-mail da pessoa; o link nunca aparece aqui." action={<AddManagerDialog scope="school" scopeId={school.id} title={t.kind === "company" ? "Adicionar gestor de RH" : "Adicionar coordenação"} action={addManagerAction} />} />
      <ul className="mt-3 flex flex-col divide-y divide-border">
        {school.staff.map((m) => {
          const invite = m.accountStatus === "invited" ? invites.get(m.accountId) : undefined;
          return (
            <li key={m.accountId} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="font-semibold">{m.fullName}</p>
                <p className="truncate text-body-md text-muted-foreground">
                  {m.email} · {m.role === "school_admin" ? t.Admin : t.Staff}
                </p>
                {invite?.lastError ? <p className="text-label-sm font-normal text-denied">{invite.lastError}</p> : null}
              </div>
              <div className="flex items-center gap-2">
                {m.accountStatus === "active" ? <Badge tone="success">Conta ativa</Badge> : null}
                {m.accountStatus === "suspended" ? <Badge tone="danger">Conta suspensa</Badge> : null}
                {m.accountStatus === "invited" ? <Badge tone={invite ? INVITE_LABEL[invite.status].tone : "warning"}>{invite ? INVITE_LABEL[invite.status].text : "Convite pendente"}</Badge> : null}
                {m.accountStatus === "invited" && m.role === "school_admin" ? (
                  <>
                    <CoordinatorEmailDialog schoolId={school.id} accountId={m.accountId} fullName={m.fullName} email={m.email} action={correctCoordinatorEmailAction} />
                    <SubmitForm action={resendInviteAction} fields={{ schoolId: school.id, accountId: m.accountId }} label="Reenviar convite" variant="secondary" size="sm" block={false} successMessage="Convite colocado na fila de envio." />
                  </>
                ) : null}
                {m.accountStatus === "invited" ? <CancelInviteDialog scope="school" scopeId={school.id} accountId={m.accountId} fullName={m.fullName} action={revokeInviteAction} /> : null}
              </div>
            </li>
          );
        })}
      </ul>
      <PendingInvitations scope="school" scopeId={school.id} invitations={pending} resend={resendRoleInvitationAction} cancel={revokeInviteAction} />
    </Card>
  );
}

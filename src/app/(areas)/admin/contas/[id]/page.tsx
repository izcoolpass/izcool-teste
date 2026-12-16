import { Megaphone } from "lucide-react";
import type { Metadata, Route } from "next";
import { notFound } from "next/navigation";
import { requireActor } from "@/modules/identity";
import { AccountActions, AccountActivity, AccountFacts, AccountProfiles, accountDetail, AccountStatusBadge, supportActor, supportDeps, viewableProfiles } from "@/modules/support";
import { ButtonLink } from "@/shared/ui/button-link";
import { BackLink, PageHeader } from "@/shared/ui/navigation";
import { changeEmailAction, resendInviteAction, sendPasswordResetAction, setAccountStatusAction, signOutEverywhereAction, startSupportViewAction, unlockAttemptsAction } from "../actions";

export const metadata: Metadata = { title: "Conta" };

/** D117 — one account: who it is, how it signs in, what happened, and the support actions. */
export default async function AccountDetailPage({ params }: PageProps<"/admin/contas/[id]">) {
  const admin = await requireActor("admin");
  const { id } = await params;
  const [result, viewProfiles] = await Promise.all([accountDetail(supportDeps(), supportActor(admin), id), viewableProfiles(supportDeps(), supportActor(admin), id)]);
  if (!result.success) notFound();
  const account = result.data;

  return (
    <div className="flex flex-col gap-6">
      <BackLink href="/admin/contas">Contas</BackLink>
      <PageHeader title={account.fullName} description={<AccountStatusBadge status={account.status} />}
        actions={
          <ButtonLink href={`/admin/notificacoes?conta=${account.id}` as Route} variant="secondary">
            <Megaphone aria-hidden />
            Mandar aviso
          </ButtonLink>
        }
      />
      <AccountActions
        account={account}
        viewerId={admin.accountId}
        viewProfiles={viewProfiles}
        actions={{
          passwordReset: sendPasswordResetAction,
          signOut: signOutEverywhereAction,
          changeEmail: changeEmailAction,
          setStatus: setAccountStatusAction,
          resendInvite: resendInviteAction,
          unlock: unlockAttemptsAction,
          startView: startSupportViewAction,
        }}
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <AccountFacts account={account} />
        <AccountProfiles account={account} />
      </div>
      <AccountActivity account={account} />
    </div>
  );
}

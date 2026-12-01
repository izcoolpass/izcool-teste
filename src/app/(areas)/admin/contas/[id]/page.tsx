import { Megaphone } from "lucide-react";
import type { Metadata, Route } from "next";
import { notFound } from "next/navigation";
import { requireActor } from "@/modules/identity";
import { AccountActions, AccountActivity, AccountFacts, AccountProfiles, accountDetail, AccountStatusBadge, supportActor, supportDeps } from "@/modules/support";
import { ButtonLink } from "@/shared/ui/button-link";
import { BackLink, PageHeader } from "@/shared/ui/navigation";
import { changeEmailAction, resendInviteAction, sendPasswordResetAction, setAccountStatusAction, signOutEverywhereAction, unlockAttemptsAction } from "../actions";

export const metadata: Metadata = { title: "Conta" };

/** D117 — one account: who it is, how it signs in, what happened, and the support actions. */
export default async function AccountDetailPage({ params }: PageProps<"/admin/contas/[id]">) {
  const admin = await requireActor("admin");
  const result = await accountDetail(supportDeps(), supportActor(admin), (await params).id);
  if (!result.success) notFound();
  const account = result.data;

  return (
    <div className="flex flex-col gap-6">
      <BackLink href="/admin/contas">Contas</BackLink>
      <PageHeader title={account.fullName} description={<AccountStatusBadge status={account.status} />}
        actions={
          <ButtonLink href={`/admin/avisos?conta=${account.id}` as Route} variant="secondary">
            <Megaphone aria-hidden />
            Mandar aviso
          </ButtonLink>
        }
      />
      <AccountActions
        account={account}
        viewerId={admin.accountId}
        actions={{
          passwordReset: sendPasswordResetAction,
          signOut: signOutEverywhereAction,
          changeEmail: changeEmailAction,
          setStatus: setAccountStatusAction,
          resendInvite: resendInviteAction,
          unlock: unlockAttemptsAction,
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

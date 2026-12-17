import { UserRoundX } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { areaOf, AuthHeading, homeFor, ProfilePicker, requireSession, SubmitForm } from "@/modules/identity";
import { myRoleInvitations } from "@/modules/tenancy";
import { INSTITUTION } from "@/shared/domain/client-terms";
import { safeReturnPath } from "@/shared/kernel/return-path";
import { Alert } from "@/shared/ui/alert";
import { EmptyState } from "@/shared/ui/feedback";
import { selectProfileAction, signOutAction } from "../actions";

export const metadata: Metadata = { title: "Escolher perfil" };

/** Profile picker (D49): shown when an account has more than one profile; also the "switch" page. */
export default async function ChooseProfilePage({ searchParams }: PageProps<"/escolher-perfil">) {
  const params = await searchParams;
  const next = safeReturnPath(typeof params.next === "string" ? params.next : null);
  const state = await requireSession();
  if (state.kind === "suspended") redirect("/acesso-negado?motivo=conta-suspensa");
  if (state.kind === "invited") redirect("/convite");

  const { profiles } = state.context;
  if (profiles.length === 1) redirect(homeFor(areaOf(profiles[0]!), next) as Route);

  // D134: a login that only opens cards (own, dependent or a ward's) is asked which card, not which role.
  const onlyCards = profiles.length > 0 && profiles.every((p) => p.kind !== "role");
  const waiting = (await myRoleInvitations({ accountId: state.claims.accountId })).length;
  const heading = profiles.length === 0 ? "Nenhum acesso ativo" : onlyCards ? "Qual carteirinha você quer abrir?" : "Como você quer entrar?";
  return (
    <>
      <AuthHeading title={heading} description={`Olá, ${state.context.account.fullName.split(" ")[0]}.`} />
      {waiting > 0 ? (
        <Alert tone="info" title={waiting === 1 ? "Você tem um convite esperando" : `Você tem ${waiting} convites esperando`}>
          <Link href={"/convites" as Route}>Ver convites</Link>
        </Alert>
      ) : null}
      {profiles.length ? (
        <ProfilePicker profiles={profiles} action={selectProfileAction} next={next} />
      ) : (
        <EmptyState
          icon={<UserRoundX />}
          title="Sua conta não tem carteirinha nem acesso ativo"
          reason={`Isso acontece quando a ${INSTITUTION.one} ou a loja ainda não concluiu seu cadastro, ou quando o acesso foi encerrado. Fale com quem fez o seu cadastro.`}
        />
      )}
      <SubmitForm action={signOutAction} label="Sair" variant="ghost" />
    </>
  );
}

import { Repeat, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { GuardianClaim } from "@/modules/guardianship";
import { AccountClosure, accountClosureDeps, accountClosureStatus, accountDeletionBlocker, accountDeletionDeps, DeleteAccount } from "@/modules/membership";
import { AccountEmail, accountProfileDeps, AccountProfileForm, formatEmailChangeDate, nextEmailChangeAt, NewPasswordForm, profileKey, profileLabel, readAccountProfile, requireActor } from "@/modules/identity";
import { ownSoleAdminNotes, supportDeps } from "@/modules/support";
import { APP_VERSION } from "@/shared/config/version";
import type { Area } from "@/shared/domain/access";
import { formatBrPhone } from "@/shared/domain/phone";
import { serverEnv } from "@/shared/infrastructure/env";
import { shortCommit } from "@/shared/infrastructure/health/health-check";
import { Alert } from "@/shared/ui/alert";
import { Badge } from "@/shared/ui/badge";
import { ButtonLink } from "@/shared/ui/button-link";
import { Card } from "@/shared/ui/card";
import { InstallAppPrompt } from "@/shared/ui/install/install-app-prompt";
import { PageHeader } from "@/shared/ui/navigation";
import { changePasswordAction, confirmAccountDeletionAction, requestAccountClosureAction, requestAccountDeletionCodeAction, requestEmailChangeAction, updateAccountProfileAction, withdrawAccountClosureAction } from "../(auth)/actions";
import { cancelGuardianRequestAction, claimGuardianAction } from "./guardian-request-actions";

/**
 * "Minha conta" for any area, drawn inside that area's own shell: the person's data, the profiles
 * they can act as, and the password. One component, mounted at `<area>/conta` by each area; `after` is an area-specific section (D120).
 */
export async function AccountPage({ area, emailOutcome, after }: { area: Area; emailOutcome?: string | string[]; after?: ReactNode }) {
  const actor = await requireActor(area);
  const account = await readAccountProfile(accountProfileDeps(), actor.accountId);
  if (!account) notFound();
  const active = profileKey(actor.profile);
  const nextEmailChange = nextEmailChangeAt(account.emailChangedAt, new Date());
  const self = { accountId: actor.accountId, requestIp: actor.requestIp };
  const [deletion, closure] = await Promise.all([accountDeletionBlocker(accountDeletionDeps(), self), accountClosureStatus(accountClosureDeps(), self)]);
  const soleOf = closure.eligible ? await ownSoleAdminNotes(supportDeps(), actor.accountId) : [];
  return (
    <div className="@container flex flex-col gap-6">
      <PageHeader title="Minha conta" description="Seus dados, os perfis que você usa e a senha de acesso." />
      <div className="flex max-w-4xl flex-col gap-4">
        <EmailOutcomeAlert outcome={emailOutcome} />
        <Section
          id="dados"
          title="Seus dados"
          description="O nome aparece no menu e nos registros de quem você atende."
        >
          <div className="flex flex-col gap-6">
            <AccountProfileForm action={updateAccountProfileAction} fullName={account.fullName} phone={account.phone ? formatBrPhone(account.phone) : ""} />
            <AccountEmail email={account.email} action={requestEmailChangeAction} nextAllowedLabel={nextEmailChange ? formatEmailChangeDate(nextEmailChange) : null} />
          </div>
        </Section>
        <Section id="senha" title="Trocar senha" description="Depois da troca, os outros aparelhos conectados à sua conta saem automaticamente.">
          <NewPasswordForm action={changePasswordAction} submitLabel="Salvar nova senha" withCurrent successMessage="Senha alterada. Os outros aparelhos foram desconectados." />
        </Section>
        <Section
          id="perfis"
          title="Seus perfis"
          description={actor.profiles.length > 1 ? "Você acessa o sistema por mais de um perfil." : "Este é o perfil da sua conta."}
        >
          <ul className="flex flex-col divide-y divide-border">
            {actor.profiles.map((profile) => (
              <li key={profileKey(profile)} className="flex min-h-11 flex-wrap items-center justify-between gap-2 py-2">
                <span className="min-w-0">
                  <span className="block text-body-md font-semibold">{profileLabel(profile)}</span>
                  <span className="block text-body-md text-muted-foreground">{profile.scopeName}</span>
                </span>
                {profileKey(profile) === active ? <Badge tone="info">Em uso</Badge> : null}
              </li>
            ))}
          </ul>
          {actor.profiles.length > 1 ? (
            <ButtonLink href="/escolher-perfil" variant="secondary" className="mt-4 self-start">
              <Repeat aria-hidden />
              Trocar perfil
            </ButtonLink>
          ) : null}
        </Section>
        {/* D136 — only a member can be a guardian: staff accounts (RH, coordenação, lojas) have no card. */}
        {area === "membro" ? (
          <Section
            id="responsavel"
            title="Sou responsável por um aluno"
            description="Já tem login e a escola ainda não ligou você ao seu filho? Peça aqui: a escola confere e responde por e-mail."
          >
            <GuardianClaim accountId={actor.accountId} claim={claimGuardianAction} cancel={cancelGuardianRequestAction} />
          </Section>
        ) : null}
        {after}
        <InstallAppPrompt variant="inline" />
        {/* Destructive actions stay last, in one block the danger-zone styling targets (D161). */}
        <section id="zona-perigosa" aria-labelledby="zona-perigosa-titulo" className="flex flex-col gap-4 rounded-card bg-denied-bg p-4 ring-1 ring-denied">
          <div className="flex items-start gap-3 text-denied">
            <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
            <div className="flex min-w-0 flex-col gap-0.5">
              <h2 id="zona-perigosa-titulo" className="text-title-md">Zona de perigo</h2>
              <p className="text-body-md">{closure.eligible ? "Encerrar a conta tira o seu acesso ao sistema. Confira antes de pedir." : "O que você fizer aqui não tem volta."}</p>
            </div>
          </div>
          {closure.eligible ? (
            <Section
              id="encerrar"
              title="Encerrar a conta"
              description="Contas com acesso de equipe são encerradas pela equipe da izcool, porque envolvem o contrato e os dados da instituição ou da loja. Envie o pedido e a equipe entra em contato."
            >
              <AccountClosure status={closure} soleOf={soleOf} name={account.fullName} email={account.email} action={requestAccountClosureAction} withdraw={withdrawAccountClosureAction} />
            </Section>
          ) : (
            <Section id="excluir" title="Excluir conta" description="Apaga a sua conta e todos os seus dados de uma vez. Pedimos um código enviado ao seu e-mail para confirmar.">
              <DeleteAccount email={account.email} blocked={deletion.blocked} requestCode={requestAccountDeletionCodeAction} confirm={confirmAccountDeletionAction} />
            </Section>
          )}
        </section>
        <p className="tabular text-label-sm text-muted-foreground">Versão {APP_VERSION}{area === "admin" ? deploymentLabel() : ""}</p>
      </div>
    </div>
  );
}

const ENVIRONMENT = { local: "Ambiente local", test: "Teste", production: "Produção" } as const;

/** D172 — only the super admin sees which environment and commit this is. */
function deploymentLabel(): string {
  const env = serverEnv();
  return ` · ${ENVIRONMENT[env.APP_ENV]} · ${shortCommit(env.VERCEL_GIT_COMMIT_SHA)}`;
}

/** D115 — the e-mail change link lands here with its outcome in `?email=`. */
function EmailOutcomeAlert({ outcome }: { outcome?: string | string[] }) {
  if (outcome === "alterado") return <Alert tone="success" title="E-mail alterado.">Use o novo endereço para entrar na próxima vez.</Alert>;
  if (outcome === "pendente") {
    return <Alert tone="info" title="Falta confirmar no outro e-mail.">Abra o link que enviamos para o seu e-mail antigo também.</Alert>;
  }
  if (outcome === "recusado") {
    return (
      <Alert tone="danger" title="Não foi possível trocar o e-mail.">
        Esse endereço já pertence a outra conta, ou a última troca foi há menos de 30 dias. Seu e-mail de acesso continua o mesmo.
      </Alert>
    );
  }
  return null;
}

/** Narrow container: title above the form. Wide container: title and help beside it, form kept readable. */
export function Section({ id, title, description, children }: { id: string; title: string; description: string; children: ReactNode }) {
  return (
    <Card as="section" aria-labelledby={id} className="grid gap-4 @[720px]:grid-cols-[minmax(0,15rem)_minmax(0,28rem)] @[720px]:gap-10">
      <div className="flex min-w-0 flex-col gap-1">
        <h2 id={id} className="text-title-md">{title}</h2>
        <p className="text-body-md text-muted-foreground">{description}</p>
      </div>
      <div className="flex min-w-0 flex-col">{children}</div>
    </Card>
  );
}

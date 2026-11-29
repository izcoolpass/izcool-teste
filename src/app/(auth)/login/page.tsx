import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthHeading, DemoLoginForm, LoginForm, sessionState } from "@/modules/identity";
import { SavedCardEraser } from "@/modules/membership";
import { brand } from "@/shared/config/brand";
import { INSTITUTION } from "@/shared/domain/client-terms";
import { DEMO_LOGIN_HINT } from "@/shared/domain/demo";
import { isDemoMode } from "@/shared/infrastructure/env";
import { currentHostKind } from "@/shared/infrastructure/http/current-host";
import { safeReturnPath } from "@/shared/kernel/return-path";
import { Alert } from "@/shared/ui/alert";
import { demoLoginAction, loginAction } from "../actions";

export const metadata: Metadata = { title: "Entrar" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const params = await searchParams;
  const next = safeReturnPath(typeof params.next === "string" ? params.next : null);
  if ((await sessionState()).kind === "active") redirect((await currentHostKind()) === "admin" ? "/admin" : "/escolher-perfil");

  if (isDemoMode()) {
    // D121: personas instead of the e-mail form; no recovery, activation or other link that needs e-mail.
    return (
      <>
        <AuthHeading title={`Boas-vindas ao ${brand.name}`} description={DEMO_LOGIN_HINT} />
        <SavedCardEraser />
        <DemoLoginForm action={demoLoginAction} />
        <p className="text-center text-label-sm font-normal text-muted-foreground">
          Ao entrar, você concorda com os{" "}
          <Link href="/termos" className="underline underline-offset-2">
            termos de uso
          </Link>
          .
        </p>
      </>
    );
  }

  return (
    <>
      <AuthHeading title={`Boas-vindas ao ${brand.name}`} description="Acesse sua conta para continuar." />
      {/* D93: signed out on this phone, so no saved card stays behind. */}
      <SavedCardEraser />
      {params.motivo === "sessao-encerrada" ? (
        <Alert tone="info" title="Sua sessão terminou">
          Por segurança, entre de novo. Isso acontece quando a senha muda ou a conta é encerrada em outro aparelho.
        </Alert>
      ) : null}
      {params.motivo === "conta-excluida" ? (
        <Alert tone="success" title="Sua conta foi excluída">
          Seus dados foram apagados. Se quiser voltar um dia, a instituição faz um novo cadastro.
        </Alert>
      ) : null}
      <LoginForm action={loginAction} next={next} />
      <p className="text-center text-body-md text-muted-foreground">
        Recebeu um código da {INSTITUTION.one}?{" "}
        <Link href="/ativar" className="font-semibold text-brand-text">
          Ativar com código
        </Link>
      </p>
      <p className="text-center text-label-sm font-normal text-muted-foreground">
        Ao entrar, você concorda com os{" "}
        <Link href="/termos" className="underline underline-offset-2">
          termos de uso
        </Link>
        .
      </p>
    </>
  );
}

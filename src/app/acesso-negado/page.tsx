import { ShieldX } from "lucide-react";
import type { Metadata } from "next";
import { sessionState, SubmitForm } from "@/modules/identity";
import { SavedCardEraser } from "@/modules/membership";
import { brand } from "@/shared/config/brand";
import { ButtonLink } from "@/shared/ui/button-link";
import { SystemPage } from "@/shared/ui/system-page";
import { signOutAction } from "../(auth)/actions";

export const metadata: Metadata = { title: "Acesso negado" };

const REASONS: Record<string, { title: string; body: string }> = {
  "conta-suspensa": {
    title: "Sua conta está suspensa",
    body: `O acesso foi pausado pela escola ou pela administração do ${brand.name}. Fale com a secretaria da escola para entender o motivo.`,
  },
  "modo-suporte": {
    title: "O modo suporte é só para olhar",
    body: "No modo suporte não dá para mudar nada em nome da pessoa. Nada foi gravado. Para corrigir algo, use as ações da conta em Contas.",
  },
  mfa: {
    title: "Confirme sua identidade",
    body: "Esta área exige verificação em duas etapas. Entre de novo e conclua a verificação para continuar.",
  },
};

/**
 * Also erases the carteirinha salva (BIZ-8): a suspended account, or whoever lands here on a shared
 * phone, must not keep an offline card. A member who simply opened the wrong area gets it back on
 * the next online view of the card.
 */
export default async function AccessDeniedPage({ searchParams }: PageProps<"/acesso-negado">) {
  const { motivo } = await searchParams;
  const signedIn = (await sessionState()).kind !== "anonymous";
  const reason = typeof motivo === "string" && Object.hasOwn(REASONS, motivo) ? REASONS[motivo] : undefined;
  return (
    <SystemPage
      icon={<ShieldX />}
      tone="danger"
      title={reason?.title ?? "Você não tem acesso a esta página"}
      actions={
        <>
          <ButtonLink href="/escolher-perfil" size="lg" block>
            Ir para o meu início
          </ButtonLink>
          <ButtonLink href="/login" variant="secondary" size="lg" block>
            Entrar com outra conta
          </ButtonLink>
          {signedIn ? <SubmitForm action={signOutAction} label="Sair" variant="ghost" size="lg" block /> : null}
        </>
      }
    >
      <p>{reason?.body ?? "Ela pertence a outro perfil ou a outra escola. Se você tem mais de um perfil, troque para o perfil certo."}</p>
      <SavedCardEraser />
    </SystemPage>
  );
}

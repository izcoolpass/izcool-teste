import { KeyRound, ShieldCheck, Smartphone } from "lucide-react";
import type { ReactNode } from "react";

function Block({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section className="flex gap-3">
      <span aria-hidden className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand-soft-foreground [&>svg]:size-5">
        {icon}
      </span>
      <div className="flex min-w-0 flex-col gap-1.5">
        <h2 className="text-title-md">{title}</h2>
        <div className="flex flex-col gap-1.5 text-body-md text-muted-foreground">{children}</div>
      </div>
    </section>
  );
}

/**
 * D154 — what the optional second step is, which app to install and what happens, shown before anything is
 * turned on. Free apps only are named; the store search works on any phone.
 */
export function MfaGuide() {
  return (
    <div className="flex flex-col gap-5">
      <Block icon={<ShieldCheck />} title="Como funciona">
        <p>Depois de ativar, cada login pede a senha e, em seguida, um código de 6 dígitos que aparece num app do seu celular.</p>
        <p>O código muda a cada 30 segundos e funciona mesmo sem internet. Quem descobrir a sua senha não entra sem o seu celular.</p>
      </Block>
      <Block icon={<Smartphone />} title="Antes de começar, instale um app autenticador">
        <p>Procure na loja de apps do celular (Play Store ou App Store). Os dois são gratuitos:</p>
        <ul className="flex list-disc flex-col gap-1 pl-5">
          <li>
            <span className="font-semibold text-foreground">Google Authenticator</span>, para Android e iPhone
          </li>
          <li>
            <span className="font-semibold text-foreground">Microsoft Authenticator</span>, para Android e iPhone
          </li>
        </ul>
        <p>Já usa um gerenciador de senhas com códigos (como o 1Password)? Ele também serve.</p>
      </Block>
      <Block icon={<KeyRound />} title="O que vai acontecer">
        <ol className="flex list-decimal flex-col gap-1 pl-5">
          <li>Você toca em Gerar QR code.</li>
          <li>No app, toca em + e lê o QR code com a câmera (ou digita a chave que aparece embaixo).</li>
          <li>Digita aqui o código de 6 dígitos que o app mostrar.</li>
          <li>Guarda os 10 códigos de recuperação: eles abrem a sua conta se você perder ou trocar de celular.</li>
        </ol>
        <p>Depois de ativada, a verificação fica ligada nesta conta. Para desligar, fale com contato@izcool.com.br.</p>
      </Block>
    </div>
  );
}

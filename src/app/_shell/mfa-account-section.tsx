import { requireActor } from "@/modules/identity";
import { MfaAccountPanel, mfaDeps, readMfaStatus } from "@/modules/mfa";
import { AREA_HOME, type Area } from "@/shared/domain/access";
import { regenerateAppCodesAction } from "../(auth)/verificacao/actions";
import { Section } from "./account-page";

/** D154 — the optional second step in "Minha conta" of the school, network and store areas. */
export async function MfaAccountSection({ area }: { area: Area }) {
  const actor = await requireActor(area);
  // D157: the status is read from the signed-in Auth session — in support mode that is the admin's, not the person's.
  if (actor.impersonation) return null;
  const status = await readMfaStatus(mfaDeps(), { accountId: actor.accountId });
  const account = `${AREA_HOME[area]}/conta`;
  return (
    <Section id="verificacao" title="Verificação em duas etapas" description="Opcional. Além da senha, um código do app do seu celular a cada login: quem descobrir a senha não entra sem ele.">
      <MfaAccountPanel status={status} regenerate={regenerateAppCodesAction} enrollHref={`/verificacao/ativar?next=${encodeURIComponent(account)}`} doneHref={account} optional />
    </Section>
  );
}

import { Mail, MessageCircle } from "lucide-react";
import { formatBrPhone, whatsappLink } from "@/shared/domain/phone";
import { DEMO_URL } from "../../domain/links";
import { getSiteContent } from "../../infrastructure/site-reader";
import { ContactForm } from "../contact-form";
import { SubHero } from "../hero";
import { hrefOf } from "../links";
import { Heading, IconChip, Kicker, Pill, Section } from "../parts";

type Action = Parameters<typeof ContactForm>[0]["action"];

/** Contact: the form (sent through the mail outbox) and the other ways to talk. `action` is the server action, passed by the route. */
export async function ContactPage({ action }: { action: Action }) {
  const home = await hrefOf("site:/");
  const { copy } = await getSiteContent();
  const email = copy["contact.email"];
  const whatsapp = copy["contact.whatsapp"];
  return (
    <>
      <SubHero
        active="/contato"
        kicker="contato"
        title={"Quero o Izcool pass\nna minha {instituição}"}
        lead="Conte um pouco sobre a escola ou a empresa. A gente responde pelo e-mail ou pelo WhatsApp que você deixar."
        className="md:min-h-120"
      />
      <main id="conteudo">
        <Section tone="background" to="night" className="pt-10 md:pt-18" labelledBy="outras-formas">
          <div className="flex flex-col gap-8 md:flex-row md:items-start md:justify-between md:gap-15">
            <ContactForm action={action} home={home} demo={DEMO_URL} />
            <aside className="flex flex-col gap-5 md:w-95">
              <Kicker>outras formas de falar</Kicker>
              <Heading id="outras-formas" size="site-h3" className="md:text-4xl md:leading-10">{"Prefere ver\nantes de {falar}?"}</Heading>
              <p className="site-body text-muted-foreground">A demonstração mostra o painel da escola ou do RH, o painel da loja, o balcão e a carteirinha com dados fictícios.</p>
              <div>
                <Pill to="demo" kind="ice" size="md">Ver demonstração</Pill>
              </div>
              <div className="flex items-center gap-3 pt-2">
                <IconChip icon={Mail} size={44} />
                <div className="flex flex-col">
                  <span className="text-xs text-muted-foreground">E-mail</span>
                  <a href={`mailto:${email}`} className="inline-flex min-h-6 items-center font-display text-base font-semibold text-foreground no-underline hover:underline">{email}</a>
                </div>
              </div>
              {whatsapp ? (
                <div className="flex items-center gap-3">
                  <IconChip icon={MessageCircle} size={44} />
                  <div className="flex flex-col">
                    <span className="text-xs text-muted-foreground">WhatsApp</span>
                    <a href={whatsappLink(whatsapp)} className="inline-flex min-h-6 items-center font-display text-base font-semibold text-foreground no-underline hover:underline">{formatBrPhone(whatsapp)}</a>
                  </div>
                </div>
              ) : null}
            </aside>
          </div>
        </Section>
      </main>
    </>
  );
}

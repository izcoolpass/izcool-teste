import type { LinkTarget } from "../domain/links";
import { CONTAINER, Heading, Pill, Wave } from "./parts";

const DEFAULT_LEAD = "Conte um pouco sobre a escola ou a empresa. A gente responde pelo e-mail ou pelo WhatsApp que você deixar.";

type Action = readonly [label: string, to: LinkTarget];

/** The cobalt call to action that closes a page, with the wave into the night footer. */
export function Cta({
  title = "Leve o Izcool pass para a sua escola ou empresa",
  lead = DEFAULT_LEAD,
  primary = ["Quero na minha escola ou empresa", "site:/contato"],
  secondary = ["Ver demonstração", "demo"],
}: {
  title?: string;
  lead?: string;
  primary?: Action;
  secondary?: Action | null;
}) {
  return (
    <section aria-labelledby="cta-title" className="relative isolate overflow-hidden bg-linear-160 from-cobalt to-cobalt-deep text-white">
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
        <span className="absolute -top-40 right-0 size-55 rounded-full bg-mint md:-top-10 md:-right-20 md:size-130" />
        <span className="absolute top-11 right-4 size-4.5 rounded-full bg-white md:top-87 md:right-1/4 md:size-10" />
      </div>
      <div className={`${CONTAINER} flex flex-col gap-5 pt-18 pb-14 md:gap-7 md:pt-28 md:pb-26`}>
        <Heading id="cta-title" on="cobalt" size="site-cta" className="max-w-175">{title}</Heading>
        <p className="site-lead max-w-140 text-white/90">{lead}</p>
        <div className="flex flex-col gap-3 pt-1.5 md:flex-row">
          <Pill to={primary[1]} kind="mint">{primary[0]}</Pill>
          {secondary ? <Pill to={secondary[1]} kind="ghost">{secondary[0]}</Pill> : null}
        </div>
      </div>
      <Wave to="night" />
    </section>
  );
}

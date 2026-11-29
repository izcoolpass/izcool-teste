import Image from "next/image";
import { formatBrPhone, whatsappLink } from "@/shared/domain/phone";
import type { LinkTarget } from "../domain/links";
import { getSiteContent } from "../infrastructure/site-reader";
import { A } from "./links";
import { CONTAINER } from "./parts";

const COLUMNS: readonly { title: string; links: readonly (readonly [string, LinkTarget])[] }[] = [
  { title: "Produto", links: [["Para escolas e empresas", "site:/escolas"], ["Para lojas", "site:/lojas"], ["Para alunos e famílias", "site:/alunos"], ["Segurança e privacidade", "site:/seguranca"]] },
  { title: "Acesso", links: [["Ver demonstração", "demo"], ["Entrar", "app:/login"], ["Ativar com código", "app:/ativar"], ["Falar com a gente", "site:/contato"]] },
  { title: "Legal", links: [["Termos de uso", "app:/termos"], ["Privacidade", "site:/seguranca"]] },
];

const LINK = "inline-flex min-h-11 items-center text-[15px] text-white/90 no-underline hover:underline";

export async function SiteFooter() {
  const { copy } = await getSiteContent();
  const email = copy["contact.email"];
  const whatsapp = copy["contact.whatsapp"];
  return (
    <footer className="bg-night text-white">
      <div className={`${CONTAINER} flex flex-col gap-8 pt-10 pb-8 md:gap-12 md:pt-16 md:pb-10`}>
        <div className="flex flex-col gap-8 md:flex-row md:justify-between md:gap-10">
          <div className="flex flex-col gap-4 md:w-90">
            <A to="site:/" className="inline-flex w-fit">
              <Image src="/brand/izcool-pass-logo-negativo.svg" alt="Izcool pass, página inicial" width={148} height={69} className="h-auto w-33 md:w-37" />
            </A>
            <p className="text-base text-white/90">{copy["footer.tagline"]}</p>
            <a href={`mailto:${email}`} className="inline-flex min-h-11 items-center text-[15px] font-semibold text-white no-underline hover:underline">
              {email}
            </a>
            {whatsapp ? (
              <a href={whatsappLink(whatsapp)} className="inline-flex min-h-11 items-center text-[15px] font-semibold text-white no-underline hover:underline">
                WhatsApp {formatBrPhone(whatsapp)}
              </a>
            ) : null}
          </div>
          {COLUMNS.map((col) => (
            <nav key={col.title} aria-label={col.title} className="flex flex-col gap-1 md:w-50">
              <p className="pb-2 text-[13px] font-bold text-blue-400">{col.title}</p>
              {col.links.map(([label, target]) => (
                <A key={label} to={target} className={LINK}>
                  {label}
                </A>
              ))}
            </nav>
          ))}
        </div>
        <div className="flex flex-col gap-1 border-t border-white/12 pt-5 text-[13px] text-white/72 md:flex-row md:justify-between">
          <p>© Izcool pass. Todos os direitos reservados.</p>
          <p>Piloto em andamento com uma escola.</p>
        </div>
      </div>
    </footer>
  );
}

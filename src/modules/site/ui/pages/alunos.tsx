import { Camera, KeyRound, Lock, Mail, Store, type LucideIcon } from "lucide-react";
import { Badge } from "@/shared/ui/badge";
import { cn } from "@/shared/ui/cn";
import { heroImageOf } from "../../domain/content";
import { getSiteContent } from "../../infrastructure/site-reader";
import { Cta } from "../cta";
import { SubHero } from "../hero";
import { Balloon, SCHOOL_COLOURS, SchoolCard, ZecaAvatar } from "../mocks-card";
import { Check, Checks, Feature, Grid, IconChip, Num, Pill, Section, SectionHead, Split } from "../parts";

const ACTIVATE: readonly [LucideIcon, string, string][] = [
  [KeyRound, "Código da escola", "Digite o código que a escola entregou."],
  [Mail, "Link no e-mail", "Abra o link que chega no seu e-mail."],
  [Lock, "Sua senha", "Crie a senha da sua conta."],
  [Camera, "Foto", "Envie a foto. A escola aprova."],
];

const BENEFITS: readonly [string, string, string][] = [
  ["Livraria Página Um", "Livraria e papelaria", "Permanente"],
  ["Cantina Sabor & Arte", "Alimentação", "Relâmpago"],
  ["Cine Aurora", "Lazer", "Aniversariante"],
];

const CATEGORIES = ["Todas", "Alimentação", "Livraria e papelaria", "Lazer"];

function BenefitCards() {
  return (
    <Grid cols={3} className="md:gap-5">
      {BENEFITS.map(([name, category, kind]) => (
        <div key={name} aria-hidden className="overflow-hidden rounded-[1.25rem] bg-white/8 ring-1 ring-white/16">
          <div className="grid h-24 place-items-center bg-white/12">
            <Store className="size-9" />
          </div>
          <div className="flex flex-col gap-1.5 p-5">
            <p className="font-display text-[19px] leading-6 font-bold">{name}</p>
            <p className="text-sm text-white/85">{category}</p>
            <span className="mt-1.5 inline-flex h-6.5 w-fit items-center rounded-full bg-mint px-3 text-xs font-bold text-night">{kind}</span>
          </div>
        </div>
      ))}
    </Grid>
  );
}

export async function StudentsPage() {
  const site = await getSiteContent();
  const c = site.copy;
  return (
    <>
      <SubHero
        active="/alunos"
        kicker={c["alunos.eyebrow"]}
        title={c["alunos.title"]}
        lead={c["alunos.subtitle"]}
        className="md:min-h-165"
        actions={
          <>
            <Pill to="app:/ativar" kind="mint">{c["alunos.ctaLabel"]}</Pill>
            <Pill to="demo" kind="ghost">Ver demonstração</Pill>
          </>
        }
        arch={<SchoolCard width={300} />}
        image={heroImageOf(site, "alunos")}
      />
      <main id="conteudo">
        <Section tone="background" to="card" labelledBy="ativar">
          <SectionHead id="ativar" kicker="como ativar" title={"Quatro passos e a\ncarteirinha está {pronta}"} lead="A escola cadastra você e entrega o código de ativação. Sem o código da escola, a carteirinha não é ativada." />
          <Grid cols={4} className="md:gap-5">
            {ACTIVATE.map(([icon, title, body], i) => (
              <Feature
                key={title}
                top={
                  <div className="flex items-center justify-between">
                    <Num n={i + 1} className="size-12 text-xl" />
                    <IconChip icon={icon} size={44} />
                  </div>
                }
                title={title}
              >
                {body}
              </Feature>
            ))}
          </Grid>
        </Section>
        <Section tone="card" to="background" labelledBy="foto">
          <div className="flex flex-col items-center gap-7 md:flex-row md:gap-20">
            <ZecaAvatar size={200} className="md:size-70" />
            <div className="flex w-full flex-col gap-4.5 md:w-140 md:gap-5.5">
              <SectionHead id="foto" kicker="a foto" title={"A foto é a sua\n{identidade} no balcão"} lead="O atendente compara o seu rosto com a foto. Por isso a escola aprova cada foto antes de a carteirinha valer." />
              <Balloon title="Como tirar a foto">Rosto centralizado, sem óculos escuros, sem boné, sem filtro e com fundo claro.</Balloon>
            </div>
          </div>
        </Section>
        <Section tone="background" to="night" labelledBy="balcao">
          <Split className="flex-col-reverse md:flex-row">
            <div className="flex flex-col gap-5 md:w-130 md:gap-6">
              <SectionHead id="balcao" kicker="no balcão" title={"Mostre a carteirinha.\nOu {diga} o código."} lead="O atendente digita o seu CPF ou o código da carteirinha e compara o seu rosto com a foto. Não tem QR code para ler." />
              <Checks>
                <Check>O código em destaque na carteirinha é mais curto de dizer que o CPF.</Check>
                <Check>Sem internet, a carteirinha salva mostra nome, escola, cor, código e validade, com o aviso de que pode estar desatualizada.</Check>
                <Check>A cópia salva não guarda a foto nem o CPF e é apagada quando você sai da conta.</Check>
                <Check>Colaboradores de empresas parceiras usam a mesma carteirinha, do mesmo jeito.</Check>
              </Checks>
            </div>
            <div className="flex justify-center max-md:order-last">
              <SchoolCard width={320} accent={SCHOOL_COLOURS[0]} />
            </div>
          </Split>
        </Section>
        <Section tone="night" to="brand-soft" labelledBy="beneficios">
          <SectionHead id="beneficios" on="dark" kicker="benefícios" title={"Os benefícios das lojas\nda {sua} escola"} lead="O catálogo mostra só os benefícios aprovados, ativos e das lojas parceiras da sua escola. Dá para buscar e filtrar por categoria." />
          <ul aria-hidden className="flex flex-wrap gap-2">
            {CATEGORIES.map((c, i) => (
              <li key={c} className={cn("inline-flex h-9 items-center rounded-full px-4 text-sm font-semibold", i === 0 ? "bg-mint text-night" : "border border-white/35 text-white")}>{c}</li>
            ))}
          </ul>
          <BenefitCards />
          <p className="text-[13px] text-white/72">Exemplo ilustrativo de lojas e benefícios.</p>
        </Section>
        <Section tone="brand-soft" to="background" labelledBy="historico">
          <Split>
            <div className="flex flex-col gap-5 md:w-140 md:gap-6">
              <SectionHead id="historico" kicker="histórico" title={"Veja o que você já\n{economizou}"} lead="Cada benefício usado aparece no seu histórico, da compra mais nova para a mais antiga." />
              <Checks>
                <Check>O histórico é do cartão que você está usando.</Check>
                <Check>Tentativas negadas não aparecem na lista.</Check>
              </Checks>
            </div>
            <div aria-hidden className="flex w-full flex-col gap-2.5 rounded-[1.75rem] bg-cobalt p-6 text-white md:w-115 md:p-9">
              <p className="text-[15px] font-semibold text-white/85">Você já economizou</p>
              <p className="font-display text-5xl leading-13 font-extrabold md:text-6xl md:leading-17">R$ ––,––</p>
              <p className="text-[15px] leading-6 text-white/90">Usos cancelados não entram na conta.</p>
              <div className="pt-1.5">
                <Badge tone="info">Exemplo</Badge>
              </div>
            </div>
          </Split>
        </Section>
        <Cta
          title={c["alunos.finalTitle"]}
          lead={c["alunos.finalText"]}
          primary={["Ativar com o código", "app:/ativar"]}
          secondary={["Falar com a gente", "site:/contato"]}
        />
      </main>
    </>
  );
}

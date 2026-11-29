import { Cake, Check as CheckIcon, DoorOpen, Infinity as InfinityIcon, Mail, Store, Ticket, Zap, type LucideIcon } from "lucide-react";
import { heroImageOf } from "../../domain/content";
import { getSiteContent } from "../../infrastructure/site-reader";
import { Cta } from "../cta";
import { SubHero } from "../hero";
import { Chip } from "../mocks-card";
import { CounterMock, PinMock } from "../mocks-counter";
import { HistoryTable } from "../mocks-panel";
import { Check, Checks, Feature, Grid, IconChip, Num, Pill, Section, SectionHead, Split } from "../parts";

const JOIN: readonly [LucideIcon, string, string][] = [
  [Mail, "A instituição envia o convite", "O convite chega por e-mail ao responsável pela loja e vale por 30 dias. A loja não se cadastra sozinha."],
  [Store, "Você aceita e completa o perfil", "Escolha qual loja aceita o convite ou crie uma nova. Complete o perfil, os endereços com horário e os atendentes."],
  [Ticket, "Você cria os benefícios", "Com a parceria ativa, a loja cria os benefícios. A instituição aprova e eles aparecem para alunos e colaboradores."],
];

const OFFERS: readonly [LucideIcon, string, string][] = [
  [InfinityIcon, "Permanente", "O benefício base da loja. Não tem data para acabar."],
  [Zap, "Relâmpago", "Com início e fim, por no máximo 14 dias."],
  [Cake, "Aniversariante", "Vale no mês de aniversário, uma vez por ano para cada pessoa."],
  [DoorOpen, "Primeira visita", "Uma vez por pessoa, só para quem nunca usou um benefício da loja."],
];

const SHIFT: readonly [string, string][] = [
  ["O PIN de 4 números identifica o atendente", "Cada atendente tem o próprio PIN. Não há lista para escolher o nome."],
  ["O turno acaba sozinho", "Depois de 30 minutos parado ou 12 horas no total. Sair da conta também encerra."],
  ["O sistema decide", "A tela fica verde ou vermelha. Na vermelha, aparece o motivo. O atendente só confirma o uso."],
];

export async function StoresPage() {
  const site = await getSiteContent();
  const c = site.copy;
  return (
    <>
      <SubHero
        active="/lojas"
        kicker={c["lojas.eyebrow"]}
        title={c["lojas.title"]}
        lead={c["lojas.subtitle"]}
        actions={
          <>
            <Pill to="site:/contato" kind="mint">{c["lojas.ctaLabel"]}</Pill>
            <Pill to="demo" kind="ghost">Ver demonstração</Pill>
          </>
        }
        archWidth="w-100"
        image={heroImageOf(site, "lojas")}
        arch={
          <>
            <CounterMock className="w-85" />
            <Chip label="Turno aberto" detail="Atendente: Bruno Sá" className="absolute top-2 -left-44" />
          </>
        }
      />
      <main id="conteudo">
        <Section tone="background" to="brand-soft" labelledBy="entrar">
          <SectionHead id="entrar" kicker="como a loja entra" title={"Entrar na rede é\n{aceitar} um convite"} lead="Quem convida é a escola ou a empresa. A loja só precisa completar o próprio perfil." />
          <Grid cols={3}>
            {JOIN.map(([icon, title, body], i) => (
              <Feature
                key={title}
                top={
                  <div className="flex items-center justify-between">
                    <Num n={i + 1} />
                    <IconChip icon={icon} size={48} />
                  </div>
                }
                title={title}
              >
                {body}
              </Feature>
            ))}
          </Grid>
        </Section>
        <Section tone="brand-soft" to="night" labelledBy="beneficios">
          <SectionHead id="beneficios" kicker="benefícios" title="Quatro tipos de {benefício}" lead="A loja escolhe o tipo, o desconto e a regra. A instituição aprova ou recusa, e a recusa traz o motivo." />
          <Grid cols={4}>
            {OFFERS.map(([icon, title, body]) => (
              <Feature key={title} icon={icon} title={title}>{body}</Feature>
            ))}
          </Grid>
        </Section>
        <Section tone="night" to="background" labelledBy="balcao">
          <Split>
            <div className="flex flex-col gap-5 md:w-140 md:gap-6.5">
              <SectionHead id="balcao" on="dark" kicker="no balcão" title={"Turno com PIN.\n{Sem QR code.}"} lead="O balcão roda no aparelho da loja. O atendente digita o CPF ou o código e compara o rosto com a foto." />
              <ul className="flex flex-col gap-4.5">
                {SHIFT.map(([title, body]) => (
                  <li key={title} className="flex items-start gap-3.5">
                    <span aria-hidden className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-mint text-night">
                      <CheckIcon className="size-4 stroke-[3]" />
                    </span>
                    <span className="flex flex-col gap-0.5">
                      <span className="font-display text-[17px] leading-6 font-semibold">{title}</span>
                      <span className="site-body text-white/85">{body}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <PinMock />
          </Split>
        </Section>
        <Section tone="background" to="brand-soft" labelledBy="historico">
          <Split>
            <div className="flex flex-col gap-5 md:w-120 md:gap-6">
              <SectionHead id="historico" kicker="histórico" title={"O que a loja\n{concedeu}"} lead="A loja vê os usos de um período, filtra por situação e exporta tudo em CSV." />
              <Checks>
                <Check>Cada uso mostra o código da carteirinha, o benefício e o atendente.</Check>
                <Check>A loja nunca vê o CPF, o nome nem a foto da pessoa no histórico.</Check>
                <Check>Usos cancelados ficam registrados como cancelados.</Check>
              </Checks>
            </div>
            <HistoryTable />
          </Split>
        </Section>
        <Cta title={c["lojas.finalTitle"]} lead={c["lojas.finalText"]} primary={["Falar com a gente", "site:/contato"]} />
      </main>
    </>
  );
}

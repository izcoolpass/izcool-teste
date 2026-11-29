import { Camera, GraduationCap, IdCard, Image as ImageIcon, KeyRound, School, ShieldCheck, Smartphone, Store, type LucideIcon } from "lucide-react";
import { cn } from "@/shared/ui/cn";
import type { LinkTarget } from "../../domain/links";
import { ArrowLink, Check, Checks, Feature, Grid, IconChip, Num, Pill, Section, SectionHead, Split } from "../parts";
import { CounterMock } from "../mocks-counter";
import { Balloon, SCHOOL_COLOURS, SchoolCard, ZecaAvatar } from "../mocks-card";

const STEPS: readonly [LucideIcon, string, string][] = [
  [KeyRound, "A escola entrega o código", "A escola cadastra o aluno e entrega o código de ativação."],
  [Camera, "O aluno ativa e envia a foto", "Com o código, o aluno cria a senha e envia a foto. A escola aprova a foto."],
  [Store, "No balcão, a loja confere", "O atendente digita o CPF ou o código e compara o rosto com a foto."],
];

export function HowItWorks() {
  return (
    <Section tone="background" to="card" labelledBy="como-funciona">
      <SectionHead id="como-funciona" kicker="como funciona" title={"Do código da escola ao\n{desconto} no balcão"} />
      <Grid cols={3}>
        {STEPS.map(([icon, title, body], i) => (
          <div key={title} className="flex flex-col gap-4 rounded-3xl bg-card p-6 shadow-sm ring-1 ring-card-ring md:p-8">
            <div className="flex items-center justify-between">
              <Num n={i + 1} className="md:size-15" />
              <IconChip icon={icon} size={48} />
            </div>
            <h3 className="font-display text-[21px] leading-6.5 font-bold md:text-2xl md:leading-7.5">{title}</h3>
            <p className="site-body text-muted-foreground">{body}</p>
          </div>
        ))}
      </Grid>
    </Section>
  );
}

interface ArchProps {
  tone: "cobalt" | "night" | "mint";
  icon: LucideIcon;
  title: string;
  to: LinkTarget;
  link: string;
  children: string;
}

const ARCH = {
  cobalt: { card: "bg-cobalt text-white", chip: "glass", body: "text-white/90", on: "dark" },
  night: { card: "bg-night text-white", chip: "mint", body: "text-white/90", on: "dark" },
  mint: { card: "bg-mint-soft text-foreground", chip: "brand", body: "text-muted-foreground", on: "light" },
} as const;

function ArchCard({ tone, icon, title, to, link, children }: ArchProps) {
  const t = ARCH[tone];
  return (
    <div className={cn("flex flex-col gap-4 rounded-t-full rounded-b-3xl px-6 pt-10 pb-7 md:min-h-125 md:px-8 md:pt-14 md:pb-8", t.card)}>
      <div className="flex justify-center pb-2">
        <IconChip icon={icon} size={88} tone={t.chip} className="max-md:size-18" />
      </div>
      <h3 className="font-display text-2xl leading-7 font-bold md:text-[28px] md:leading-8.5">{title}</h3>
      <p className={cn("site-body", t.body)}>{children}</p>
      <div className="pt-1">
        <ArrowLink to={to} on={t.on}>{link}</ArrowLink>
      </div>
    </div>
  );
}

export function ForWhom() {
  return (
    <Section tone="card" to="brand-soft" labelledBy="para-quem">
      <SectionHead id="para-quem" kicker="para quem" title="Feito para o {bairro} inteiro" />
      <Grid cols={3} className="md:gap-6">
        <ArchCard tone="cobalt" icon={School} title="Para escolas e empresas" to="site:/escolas" link="Conhecer o painel">
          A escola ou o RH cadastra alunos ou colaboradores, convida as lojas do bairro e acompanha tudo em um painel.
        </ArchCard>
        <ArchCard tone="night" icon={Store} title="Para lojas" to="site:/lojas" link="Como a loja entra">
          A loja entra por convite da escola ou da empresa, cria os benefícios e confere a pessoa no balcão.
        </ArchCard>
        <ArchCard tone="mint" icon={GraduationCap} title="Para alunos e famílias" to="site:/alunos" link="Ver como funciona">
          A carteirinha no celular, com a cor da escola, os benefícios do bairro e o histórico do que você já economizou.
        </ArchCard>
      </Grid>
    </Section>
  );
}

const NETWORK = [
  "A escola convida as lojas do bairro, por e-mail, com nome, e-mail do responsável e categoria.",
  "A loja cria os benefícios e a escola aprova ou recusa, com o motivo.",
  "A carteirinha leva o nome e a cor da escola. O Izcool pass aparece só no rodapé.",
  "Cada escola ou empresa tem a sua rede. A loja atende só as pessoas das instituições com que tem parceria.",
];

export function OwnNetwork() {
  return (
    <Section tone="brand-soft" to="night" labelledBy="rede-propria">
      <Split>
        <div className="flex flex-col gap-5 md:w-130 md:gap-7">
          <SectionHead id="rede-propria" kicker="rede própria" title={"Cada instituição monta a\n{sua} rede de parceiros"} lead="O Izcool pass não tem uma lista fixa de lojas. Quem decide quais lojas entram é a escola ou a empresa." />
          <Checks>
            {NETWORK.map((t) => (
              <Check key={t}>{t}</Check>
            ))}
          </Checks>
          <div className="pt-1">
            <Pill to="site:/escolas" size="md">Ver o que a instituição controla</Pill>
          </div>
        </div>
        <div className="flex flex-col items-center gap-4 md:relative md:block md:h-160 md:w-150">
          <span aria-hidden className="absolute top-15 left-30 hidden size-115 rounded-full bg-white md:block" />
          <span aria-hidden className="absolute top-10 right-6 hidden size-6 rounded-full bg-mint md:block" />
          <div className="md:absolute md:top-5 md:left-10">
            <SchoolCard width={270} school="Sua escola" accent={SCHOOL_COLOURS[0]} />
          </div>
          <div className="hidden md:absolute md:top-25 md:left-80 md:block">
            <SchoolCard width={270} school="Sua escola" accent={SCHOOL_COLOURS[1]} name="Caio Mendes" code="CM45-EF67" />
          </div>
          <p className="flex items-center gap-2.5 text-sm font-medium text-muted-foreground md:hidden">
            {SCHOOL_COLOURS.map((c) => (
              <span key={c} aria-hidden className="size-7 rounded-full" style={{ backgroundColor: c }} />
            ))}
            A cor é a da escola
          </p>
        </div>
      </Split>
    </Section>
  );
}

const COUNTER_STEPS = [
  "O atendente abre o turno com o PIN de 4 números.",
  "Digita o CPF ou o código da carteirinha.",
  "O sistema responde. Se estiver tudo certo, a tela fica verde. Se não, mostra o motivo.",
  "O atendente compara o rosto com a foto e confirma o uso.",
];

export function AtTheCounter() {
  return (
    <Section tone="night" to="background" labelledBy="no-balcao">
      <Split>
        <div className="flex flex-col gap-5 md:w-140 md:gap-6">
          <SectionHead id="no-balcao" on="dark" kicker="no balcão" title={"O balcão confere com\no CPF ou o código.\n{Sem QR code.}"} lead="A loja não precisa de leitor nem de câmera. O aluno só precisa saber o CPF ou o código da carteirinha." />
          <ol className="flex flex-col gap-4">
            {COUNTER_STEPS.map((t, i) => (
              <li key={t} className="flex items-start gap-3.5">
                <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-white/12 font-display text-sm font-extrabold">{i + 1}</span>
                <span className="site-body pt-0.5 text-white/90">{t}</span>
              </li>
            ))}
          </ol>
          <div className="pt-1">
            <Pill to="site:/lojas" kind="mint" size="md">Como a loja usa o balcão</Pill>
          </div>
        </div>
        <CounterMock className="md:w-125" />
      </Split>
    </Section>
  );
}

const PRIVACY: readonly [LucideIcon, string, string][] = [
  [ImageIcon, "Foto em área privada", "Só a escola, o próprio aluno e o atendente, na hora de conferir, veem a foto."],
  [IdCard, "CPF que não volta", "O atendente digita e o sistema responde sim ou não. O sistema não devolve o CPF."],
  [Smartphone, "Carteirinha salva sem foto", "A cópia guardada no celular não leva a foto nem o CPF e é apagada ao sair."],
  [ShieldCheck, "Dados sob a LGPD", "O cadastro é apagado depois do fim do vínculo, no prazo da política de retenção."],
];

export function PrivacyTeaser() {
  return (
    <Section tone="background" to="brand-soft" labelledBy="privacidade">
      <SectionHead id="privacidade" kicker="segurança e privacidade" title={"Os dados dos alunos,\n{protegidos}"} lead="Muitos alunos são menores de idade. Por isso o Izcool pass guarda só o que precisa e mostra cada dado só a quem precisa dele." />
      <Grid cols={4}>
        {PRIVACY.map(([icon, title, body]) => (
          <Feature key={title} icon={icon} title={title}>{body}</Feature>
        ))}
      </Grid>
      <ArrowLink to="site:/seguranca">Ver segurança e privacidade em detalhe</ArrowLink>
    </Section>
  );
}

export function MeetZeca() {
  return (
    <Section tone="brand-soft" to="background" labelledBy="zeca" className="md:pt-22 md:pb-14">
      <div className="flex flex-col items-center gap-7 md:flex-row md:gap-20">
        <ZecaAvatar size={240} className="md:size-90" />
        <div className="flex w-full flex-col gap-7">
          <SectionHead id="zeca" kicker="conheça o zeca" title={"O pombo que guia o\n{primeiro acesso}"} />
          <Balloon title="Seu código chegou" className="md:max-w-130">A escola entrega o código de ativação. É só digitar para criar a senha e enviar a foto.</Balloon>
          <Balloon kicker="Zeca conferiu" check className="hidden md:flex md:max-w-130">Foto enviada. Agora a escola confere e aprova.</Balloon>
        </div>
      </div>
    </Section>
  );
}

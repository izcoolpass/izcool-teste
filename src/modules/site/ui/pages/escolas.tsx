import { BadgeCheck, Briefcase, Camera, GraduationCap, IdCard, Inbox, KeyRound, LayoutDashboard, Settings, ShieldCheck, Store, Ticket, Users, type LucideIcon } from "lucide-react";
import { heroImageOf } from "../../domain/content";
import { getSiteContent } from "../../infrastructure/site-reader";
import { Cta } from "../cta";
import { SubHero } from "../hero";
import { Check, Checks, Feature, Grid, Num, Pill, Section, SectionHead, Split } from "../parts";
import { Checklist, PartnerList } from "../mocks-panel";

const GAINS: readonly [LucideIcon, string, string][] = [
  [IdCard, "Carteirinha com a sua marca", "A carteirinha leva o nome, o logo e a cor da escola ou da empresa. O Izcool pass aparece só no rodapé."],
  [Store, "Você escolhe as lojas", "Só entram as lojas que a escola convida. A escola pode pausar, retomar ou encerrar cada parceria."],
  [BadgeCheck, "Você aprova os benefícios", "A escola aprova ou recusa cada benefício, e a recusa leva um motivo que a loja lê."],
  [LayoutDashboard, "Você acompanha o uso", "O painel mostra filas de foto, pedidos e benefícios para aprovar, e o uso nas lojas parceiras."],
];

const NETWORK: readonly [string, string][] = [
  ["A escola convida", "A coordenação envia o convite com três campos: nome da loja, e-mail do responsável e categoria. O convite vale por 30 dias."],
  ["A loja entra e se completa", "O responsável abre o convite, completa o perfil da loja, cadastra os endereços e os atendentes com PIN."],
  ["O benefício chega ao aluno", "A loja cria os benefícios, a escola aprova ou recusa e os aprovados aparecem no catálogo da carteirinha."],
];

const PANEL: readonly [LucideIcon, string, string][] = [
  [GraduationCap, "Alunos", "Cadastro individual ou importação por planilha CSV."],
  [Briefcase, "Funcionários", "A equipe da escola também tem carteirinha."],
  [Camera, "Fotos", "Fila para aprovar ou reprovar cada foto, com motivo."],
  [Inbox, "Solicitações", "Pedidos de correção de dados feitos pelos alunos."],
  [Store, "Lojas parceiras", "Convidar, pausar, retomar e encerrar parcerias."],
  [Ticket, "Ofertas das lojas", "Aprovar ou recusar os benefícios criados pelas lojas."],
  [KeyRound, "Códigos de ativação", "Gerar e imprimir os códigos que a escola entrega."],
  [Settings, "Configurações", "Logo e cor da escola, que aparecem na carteirinha."],
];

const COMPANY: readonly [LucideIcon, string, string][] = [
  [Users, "Colaboradores", "Cadastro um a um ou importação por planilha CSV. Cada colaborador recebe a própria carteirinha."],
  [KeyRound, "Códigos de ativação", "O RH gera e imprime os códigos e entrega a cada colaborador."],
  [Camera, "Fotos aprovadas pelo RH", "O RH aprova ou reprova cada foto, com o motivo, antes de a carteirinha valer."],
  [Store, "Lojas perto da empresa", "O RH convida as lojas do entorno e aprova cada benefício antes de ele aparecer no catálogo."],
  [IdCard, "A marca da empresa", "A carteirinha leva o nome, o logo e a cor da empresa."],
  [ShieldCheck, "Cuidado com os dados", "Segue a LGPD. A loja confere a pessoa no balcão, mas no histórico não vê CPF, nome nem foto."],
];

/** D143: the same product for companies, where the RH runs the panel and the members are colaboradores. */
function ForCompanies() {
  return (
    <Section tone="background" labelledBy="empresas">
      <SectionHead id="empresas" kicker="para empresas" title={"Benefício no bairro para\nos {colaboradores}"} lead="Empresas e fábricas usam o mesmo Izcool pass. O RH cuida de tudo em um painel só, e os colaboradores usam a carteirinha nas lojas perto do trabalho." />
      <Grid cols={3}>
        {COMPANY.map(([icon, title, body]) => (
          <Feature key={title} icon={icon} title={title}>{body}</Feature>
        ))}
      </Grid>
    </Section>
  );
}

export async function SchoolsPage() {
  const site = await getSiteContent();
  const c = site.copy;
  return (
    <>
      <SubHero
        active="/escolas"
        kicker={c["escolas.eyebrow"]}
        title={c["escolas.title"]}
        lead={c["escolas.subtitle"]}
        actions={
          <>
            <Pill to="site:/contato" kind="mint">{c["escolas.ctaLabel"]}</Pill>
            <Pill to="demo" kind="ghost">Ver demonstração</Pill>
          </>
        }
        arch={<Checklist />}
        image={heroImageOf(site, "escolas")}
      />
      <main id="conteudo">
        <Section tone="background" to="night" labelledBy="ganhos">
          <SectionHead id="ganhos" kicker="o que a instituição ganha" title={"Mais controle e mais\n{presença} no bairro"} />
          <Grid cols={4}>
            {GAINS.map(([icon, title, body]) => (
              <Feature key={title} icon={icon} title={title}>{body}</Feature>
            ))}
          </Grid>
        </Section>
        <Section tone="night" to="background" labelledBy="rede">
          <SectionHead id="rede" on="dark" kicker="como a rede funciona" title={"A escola {convida}.\nA loja se completa."} lead="A escola nunca cadastra a loja por ela. Isso tira da escola o trabalho de preencher perfil, fotos e horários." />
          <Grid cols={3}>
            {NETWORK.map(([title, body], i) => (
              <Feature key={title} tone="dark" title={title} top={<Num n={i + 1} className="bg-mint text-night" />}>
                {body}
              </Feature>
            ))}
          </Grid>
        </Section>
        <Section tone="background" to="brand-soft" labelledBy="parceiros">
          <Split>
            <div className="flex flex-col gap-5 md:w-130 md:gap-6">
              <SectionHead id="parceiros" kicker="parceiros da escola" title={"As lojas são da\n{sua} escola"} lead="Cada parceria liga uma escola a uma loja. Sem parceria ativa, a loja não enxerga os alunos daquela escola." />
              <Checks>
                <Check>A loja aceita ou pausa a parceria. A escola pausa, retoma ou encerra.</Check>
                <Check>Quem já tem conta no Izcool pass recebe o convite igual a quem ainda não tem.</Check>
                <Check>Só a escola que enviou o convite pode reenviar. O reenvio recomeça os 30 dias.</Check>
              </Checks>
            </div>
            <PartnerList />
          </Split>
        </Section>
        <Section tone="brand-soft" to="background" labelledBy="painel">
          <SectionHead id="painel" kicker="o painel da escola" title={"Tudo o que a escola\n{faz} no painel"} lead="Cada item abaixo é uma página do painel que a coordenação usa no dia a dia." />
          <Grid cols={4}>
            {PANEL.map(([icon, title, body]) => (
              <Feature key={title} icon={icon} title={title} as="h3">{body}</Feature>
            ))}
          </Grid>
        </Section>
        <ForCompanies />
        <Cta title={c["escolas.finalTitle"]} lead={c["escolas.finalText"]} />
      </main>
    </>
  );
}

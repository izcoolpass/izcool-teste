/**
 * D174 — every metric the platform collects. To add one: an entry here, plus either a query in
 * `modules/statistics/infrastructure/metrics/` (flow, stock) or a `countMetrics` call (live). No migration, no screen.
 * `tests/unit/statistics/metrics.test.ts` fails when an entry has no query, or a query has no entry.
 *
 *   flow  = events of the day, read from tables that already exist; the history is filled in by itself.
 *   stock = the situation at the end of the day; starts on the day it is first collected.
 *   live  = counted when it happens, because nothing else records it; starts on the day it ships.
 */
export type MetricKind = "flow" | "stock" | "live";
export type MetricUnit = "count" | "cents" | "seconds" | "ms" | "score";

export interface MetricDef {
  label: string;
  group: string;
  kind: MetricKind;
  unit: MetricUnit;
  /** Whose rows carry it. "platform" = nobody but the super admin can ever see it. */
  scope: "both" | "school" | "partner" | "platform";
  /** The details it is split by: key → name on screen. */
  dims: Readonly<Record<string, string>>;
  /** An average: show this metric divided by that one. Sums only; a ratio is never stored. */
  per?: string;
  /** Roles that do NOT see it until the super admin says so (the secretaria sees nothing by default). */
  offFor?: readonly MetricRole[];
}

export const METRIC_ROLES = ["network_admin", "school_admin", "school_staff", "partner_owner"] as const;
export type MetricRole = (typeof METRIC_ROLES)[number];

type Extra = Pick<MetricDef, "dims" | "per" | "offFor"> & { unit: MetricUnit };
const define = (group: string, kind: MetricKind, scope: MetricDef["scope"], label: string, extra: Partial<Extra> = {}): MetricDef => ({ group, kind, scope, label, unit: "count", dims: {}, ...extra });

const USE = "Uso e economia", COUNTER = "Balcão", CARDS = "Carteirinhas", PHOTOS = "Fotos", REQUESTS = "Solicitações e dependentes", ACCESS = "Acesso e interesse";
const OFFERS = "Ofertas", PARTNERSHIPS = "Parcerias", NPS = "Satisfação", NOTICES = "Avisos e celular", CLIENTS = "Clientes e negócio", SUPPORT = "Suporte e contas", SECURITY = "Segurança", SYSTEM = "Sistema";

const PERSON = { tipo: "Tipo de pessoa" };
const SENDS = { dims: { origem: "Origem" } };
const RESULT = { resultado: "Resultado" };
const PRICES: Partial<Extra> = { unit: "cents", offFor: ["network_admin", "school_admin"] };

export const METRICS = {
  "uso.registros": define(USE, "flow", "both", "Usos que valeram", { dims: { ...PERSON, metodo: "CPF ou código", oferta: "Tipo de oferta", dia_semana: "Dia da semana", hora: "Hora", endereco: "Endereço da loja", registro: "Com ou sem internet" } }),
  "uso.economia": define(USE, "flow", "both", "Economia dos membros", { unit: "cents", dims: { ...PERSON, oferta: "Tipo de oferta" } }),
  "uso.compras": define(USE, "flow", "both", "Valor das compras informadas", PRICES),
  "uso.compras_informadas": define(USE, "flow", "both", "Usos com o valor da compra", { offFor: ["network_admin", "school_admin"] }),
  "uso.cortesias": define(USE, "flow", "both", "Cortesias", { dims: { motivo: "Motivo" } }),
  "uso.cancelados": define(USE, "flow", "both", "Usos cancelados", { dims: { quem: "Quem cancelou" } }),
  "uso.tempo_cancelar": define(USE, "flow", "both", "Tempo até cancelar", { unit: "seconds", per: "uso.cancelados" }),
  "uso.primeiro": define(USE, "flow", "school", "Pessoas no primeiro uso", { dims: PERSON }),
  "uso.segundo": define(USE, "flow", "school", "Pessoas no segundo uso", { dims: PERSON }),
  "uso.parados_60d": define(USE, "stock", "school", "Já usaram, mas pararam há 60 dias", { dims: PERSON }),

  "balcao.consultas": define(COUNTER, "flow", "partner", "Consultas de carteirinha (com as do modo offline)", { dims: { metodo: "CPF ou código", ...RESULT } }),
  "balcao.recusas": define(COUNTER, "live", "both", "Recusas no balcão", { dims: { motivo: "Motivo", foto: "Situação da foto" } }),
  "balcao.ofertas_fora": define(COUNTER, "live", "both", "Ofertas que não valiam na consulta", { dims: { motivo: "Motivo" } }),
  "balcao.offline_recusados": define(COUNTER, "flow", "both", "Registros sem internet recusados", { dims: { motivo: "Motivo" } }),
  "balcao.turnos": define(COUNTER, "live", "partner", "Turnos abertos"),
  "balcao.atendentes_dia": define(COUNTER, "flow", "partner", "Atendentes que registraram usos no dia"),
  "balcao.tempo_registro": define(COUNTER, "flow", "both", "Tempo entre consulta e registro", { unit: "seconds", per: "balcao.registros_medidos" }),
  "balcao.registros_medidos": define(COUNTER, "flow", "both", "Registros com tempo medido"),
  "balcao.aparelhos": define(COUNTER, "stock", "partner", "Aparelhos liberados"),
  "balcao.atendentes": define(COUNTER, "stock", "partner", "Atendentes ativos"),

  "carteirinhas.cadastradas": define(CARDS, "flow", "school", "Carteirinhas cadastradas", { dims: PERSON }),
  "carteirinhas.novas_ativadas": define(CARDS, "flow", "school", "Carteirinhas ativadas", { dims: PERSON }),
  "carteirinhas.tempo_ativar": define(CARDS, "flow", "school", "Tempo entre cadastro e ativação", { unit: "seconds", per: "carteirinhas.novas_ativadas" }),
  "carteirinhas.encerradas": define(CARDS, "flow", "school", "Carteirinhas encerradas", { dims: { ...PERSON, motivo: "Motivo" } }),
  "carteirinhas.ativas": define(CARDS, "stock", "school", "Carteirinhas ativas", { dims: PERSON }),
  "carteirinhas.com_conta": define(CARDS, "stock", "school", "Ativas com conta", { dims: PERSON }),
  "carteirinhas.com_foto": define(CARDS, "stock", "school", "Ativas com foto aprovada", { dims: PERSON }),
  "carteirinhas.vencidas": define(CARDS, "stock", "school", "Ativas com validade vencida", { dims: PERSON }),
  "carteirinhas.vencem_30d": define(CARDS, "stock", "school", "Vencem em 30 dias", { dims: PERSON }),
  "carteirinhas.limite": define(CARDS, "stock", "school", "Limite de membros do plano"),
  "importacoes.planilhas": define(CARDS, "flow", "school", "Planilhas importadas", { dims: PERSON }),
  "importacoes.linhas": define(CARDS, "flow", "school", "Linhas importadas"),
  "importacoes.linhas_erro": define(CARDS, "flow", "school", "Linhas com erro"),

  "fotos.enviadas": define(PHOTOS, "flow", "school", "Fotos enviadas"),
  "fotos.primeira_aprovada": define(PHOTOS, "flow", "school", "Pessoas com a primeira foto aprovada"),
  "fotos.decididas": define(PHOTOS, "flow", "school", "Fotos avaliadas", { dims: { ...RESULT, motivo: "Motivo da recusa" } }),
  "fotos.tempo_decidir": define(PHOTOS, "flow", "school", "Tempo até avaliar a foto", { unit: "seconds", per: "fotos.decididas" }),
  "fotos.fila": define(PHOTOS, "stock", "school", "Fotos esperando"),

  "solicitacoes.pedidas": define(REQUESTS, "flow", "school", "Correções pedidas", { dims: { campo: "Campo" } }),
  "solicitacoes.decididas": define(REQUESTS, "flow", "school", "Correções decididas", { dims: RESULT }),
  "solicitacoes.tempo_decidir": define(REQUESTS, "flow", "school", "Tempo até decidir a correção", { unit: "seconds", per: "solicitacoes.decididas" }),
  "solicitacoes.fila": define(REQUESTS, "stock", "school", "Correções esperando"),
  "dependentes.pedidos": define(REQUESTS, "flow", "school", "Dependentes pedidos"),
  "dependentes.decididos": define(REQUESTS, "flow", "school", "Dependentes decididos", { dims: RESULT }),
  "dependentes.tempo_decidir": define(REQUESTS, "flow", "school", "Tempo até decidir o dependente", { unit: "seconds", per: "dependentes.decididos" }),
  "dependentes.removidos": define(REQUESTS, "flow", "school", "Dependentes removidos"),
  "dependentes.vagas_pedidas": define(REQUESTS, "flow", "school", "Pedidos para liberar vaga"),
  "dependentes.fila": define(REQUESTS, "stock", "school", "Dependentes esperando"),

  "acesso.pessoas": define(ACCESS, "live", "both", "Pessoas que entraram no dia", { dims: { perfil: "Perfil", aparelho: "Celular ou computador" } }),
  "busca.pessoas": define(ACCESS, "live", "school", "Pessoas que buscaram um benefício"),
  "busca.sem_resultado": define(ACCESS, "live", "school", "Pessoas com busca sem resultado"),
  "busca.categorias": define(ACCESS, "live", "school", "Pessoas que filtraram por categoria", { dims: { categoria: "Categoria" } }),
  "ofertas.abertas": define(ACCESS, "live", "both", "Pessoas que abriram uma oferta"),

  "ofertas.criadas": define(OFFERS, "flow", "both", "Ofertas criadas", { dims: { oferta: "Tipo de oferta" } }),
  "ofertas.decididas": define(OFFERS, "flow", "both", "Ofertas avaliadas", { dims: RESULT }),
  "ofertas.tempo_decidir": define(OFFERS, "flow", "both", "Tempo até avaliar a oferta", { unit: "seconds", per: "ofertas.decididas" }),
  "ofertas.ativas": define(OFFERS, "stock", "both", "Ofertas ativas", { dims: { oferta: "Tipo de oferta" } }),
  "ofertas.fila": define(OFFERS, "stock", "both", "Ofertas esperando aprovação"),
  "ofertas.vencem_7d": define(OFFERS, "stock", "both", "Ofertas que acabam em 7 dias"),
  "ofertas.sem_uso_30d": define(OFFERS, "stock", "both", "Ofertas sem uso há 30 dias"),

  "parcerias.mudancas": define(PARTNERSHIPS, "flow", "both", "Mudanças de situação", { dims: { situacao: "Situação" } }),
  "parcerias.total": define(PARTNERSHIPS, "stock", "both", "Parcerias", { dims: { situacao: "Situação" } }),
  "parcerias.sem_uso_30d": define(PARTNERSHIPS, "stock", "both", "Parcerias sem uso há 30 dias"),

  "nps.perguntas": define(NPS, "flow", "both", "Perguntas enviadas"),
  "nps.respostas": define(NPS, "flow", "both", "Respostas", { dims: { faixa: "Promotores, neutros e detratores" } }),
  "nps.notas": define(NPS, "flow", "both", "Nota média", { unit: "score", per: "nps.respostas" }),

  "avisos.envios": define(NOTICES, "flow", "both", "Envios", SENDS),
  "avisos.destinatarios": define(NOTICES, "flow", "both", "Pessoas alcançadas", SENDS),
  "avisos.entregues": define(NOTICES, "flow", "both", "Entregues no celular", SENDS),
  "avisos.falhas": define(NOTICES, "flow", "both", "Falhas de entrega", SENDS),
  "avisos.exibidos": define(NOTICES, "flow", "both", "Exibidos no celular", SENDS),
  "avisos.clicados": define(NOTICES, "flow", "both", "Clicados", SENDS),
  "avisos.barrados": define(NOTICES, "flow", "both", "Barrados pelo teto semanal", SENDS),
  "avisos.lidos": define(NOTICES, "flow", "school", "Avisos lidos na caixa", { dims: { tipo: "Tipo de aviso" } }),
  "avisos.aparelhos": define(NOTICES, "stock", "platform", "Aparelhos que recebem avisos"),

  "clientes.instituicoes_novas": define(CLIENTS, "flow", "platform", "Instituições novas"),
  "clientes.lojas_novas": define(CLIENTS, "flow", "platform", "Lojas novas"),
  "clientes.instituicoes": define(CLIENTS, "stock", "platform", "Instituições", { dims: { situacao: "Situação", tipo: "Escola ou empresa" } }),
  "clientes.lojas": define(CLIENTS, "stock", "platform", "Lojas", { dims: { situacao: "Situação" } }),
  "clientes.redes": define(CLIENTS, "stock", "platform", "Redes", { dims: { situacao: "Situação" } }),
  "clientes.saude": define(CLIENTS, "stock", "platform", "Nota de saúde média", { unit: "score", per: "clientes.saude_medidas" }),
  "clientes.saude_medidas": define(CLIENTS, "stock", "platform", "Instituições com nota de saúde"),
  "negocio.previsto": define(CLIENTS, "stock", "platform", "Previsto pelos planos, por mês", { unit: "cents" }),
  "negocio.recebido": define(CLIENTS, "flow", "platform", "Pagamentos recebidos", { unit: "cents" }),

  "suporte.encerramentos": define(SUPPORT, "flow", "platform", "Pedidos de encerramento"),
  "suporte.encerrados": define(SUPPORT, "flow", "platform", "Encerramentos fechados", { dims: RESULT }),
  "suporte.tempo_encerrar": define(SUPPORT, "flow", "platform", "Tempo até fechar o encerramento", { unit: "seconds", per: "suporte.encerrados" }),
  "suporte.encerramentos_fila": define(SUPPORT, "stock", "platform", "Encerramentos em aberto"),
  "suporte.cadastros_apagados": define(SUPPORT, "flow", "platform", "Cadastros apagados", { dims: { motivo: "Motivo" } }),
  "suporte.modo_suporte": define(SUPPORT, "flow", "platform", "Uso do modo suporte"),

  "seguranca.eventos": define(SECURITY, "live", "platform", "Erros e eventos de segurança", { dims: { tipo: "Tipo", gravidade: "Gravidade" } }),
  "seguranca.verificados": define(SECURITY, "flow", "platform", "Eventos verificados"),
  "seguranca.tempo_verificar": define(SECURITY, "flow", "platform", "Tempo até verificar", { unit: "seconds", per: "seguranca.verificados" }),

  "sistema.emails": define(SYSTEM, "flow", "platform", "E-mails processados", { dims: { ...RESULT, tipo: "Tipo" } }),
  "sistema.emails_fila": define(SYSTEM, "stock", "platform", "E-mails na fila"),
  "sistema.tarefas": define(SYSTEM, "live", "platform", "Execuções das tarefas diárias", { dims: { tarefa: "Tarefa e resultado" } }),
  "sistema.tempo_tarefas": define(SYSTEM, "live", "platform", "Duração das tarefas diárias", { unit: "ms", per: "sistema.tarefas", dims: { tarefa: "Tarefa e resultado" } }),
} as const satisfies Record<string, MetricDef>;

export type MetricKey = keyof typeof METRICS;
export const METRIC_KEYS = Object.keys(METRICS) as MetricKey[];
export const metricDef = (key: MetricKey): MetricDef => METRICS[key];
export const isMetricKey = (key: string): key is MetricKey => Object.hasOwn(METRICS, key);

/** One thing that just happened. `benefitId` alone is enough for an offer: its institution and store are looked up. */
export interface MetricHit {
  metric: MetricKey;
  schoolId?: string | null;
  partnerId?: string | null;
  benefitId?: string | null;
  details?: Readonly<Record<string, string>>;
  value?: number;
  /** Count once a day for this subject (a card, an account). Stored only as a keyed digest, deleted within two days. */
  once?: string;
}

/** Server-side port. Runs after the response; never throws and never makes the use case wait. */
export interface MetricCounter {
  count(hits: readonly MetricHit[]): void;
}

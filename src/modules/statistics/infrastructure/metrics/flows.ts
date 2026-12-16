import { sql, type SQL } from "drizzle-orm";

/** Where one metric comes from. Aliases are free; `at` is the instant that decides the day (São Paulo). */
export interface MetricSource {
  from: SQL;
  where?: SQL;
  school?: SQL;
  partner?: SQL;
  benefit?: SQL;
  /** Summed; 1 per row when absent. */
  value?: SQL;
  dims?: Readonly<Record<string, SQL>>;
}
export interface FlowSource extends MetricSource {
  at: SQL;
  /** Days counted again every night, when the numbers of a past day keep growing. Default: RECOUNT_DAYS. */
  recountDays?: number;
}

export const seconds = (from: SQL, to: SQL) => sql`greatest(0, extract(epoch from (${to} - ${from})))`;
export const cents = (amount: SQL) => sql`round(${amount} * 100)`;

const ofUse = { school: sql`r.school_id`, partner: sql`r.partner_id`, benefit: sql`r.benefit_id` };
const uses = { ...ofUse, from: sql`app.redemptions r left join app.benefits b on b.id = r.benefit_id`, at: sql`r.created_at`, where: sql`r.status = 'approved'` };
const personOfUse = { tipo: sql`r.member_kind::text` };
const local = sql`(r.created_at at time zone 'America/Sao_Paulo')`;

/** The Nth approved use of each person. shortcut: ranks the whole history every night; keep a per-member counter past some millions of uses. */
const nthUse = (n: number): FlowSource => ({
  from: sql`(select school_id, member_kind, created_at, row_number() over (partition by member_id order by created_at, id) as nth
               from app.redemptions where status = 'approved' and member_id is not null) r`,
  at: sql`r.created_at`, where: sql`r.nth = ${n}::int`, school: sql`r.school_id`, dims: personOfUse,
});

/** The attendant's last lookup that found a card, up to 10 minutes before the use. The lookups log keeps 90 days. */
const timed: FlowSource = {
  ...ofUse, at: sql`r.created_at`,
  from: sql`app.redemptions r cross join lateral (
      select max(a.created_at) as looked_at from app.redemption_attempts a
       where a.staff_id = r.staff_id and a.partner_id = r.partner_id and a.found and a.created_at <= r.created_at and a.created_at > r.created_at - interval '10 minutes') l`,
  where: sql`l.looked_at is not null and not r.offline_validated and r.status in ('approved', 'cancelled') and r.created_at > now() - interval '89 days'`,
};

const members = { from: sql`app.members m`, school: sql`m.school_id`, dims: { tipo: sql`m.kind::text` } };
const photos = { from: sql`app.member_photos p`, school: sql`p.school_id` };
const photosDecided = { ...photos, at: sql`p.reviewed_at`, where: sql`p.status in ('approved', 'rejected')` };
const imports = { from: sql`app.import_jobs i`, school: sql`i.school_id`, at: sql`i.created_at`, where: sql`i.status = 'applied'` };
const requests = { from: sql`app.change_requests c`, school: sql`c.school_id` };
const requestsDecided = { ...requests, at: sql`c.reviewed_at`, where: sql`c.status <> 'pending'` };
const dependents = { from: sql`app.dependent_links d`, school: sql`d.school_id` };
/** Decisions come from the audit: the row itself goes back to pending when the offer is edited, or to removed when the dependent leaves. */
const decision = (entity: string, decided: SQL, asked: SQL) => ({
  from: sql`app.audit_logs l cross join lateral (
      select max(a.created_at) as asked_at from app.audit_logs a where a.entity = l.entity and a.entity_id = l.entity_id and a.seq < l.seq and a.action in (${asked})) q`,
  at: sql`l.created_at`, where: sql`l.entity = ${entity}::text and l.action in (${decided})`,
});
const waited = seconds(sql`coalesce(q.asked_at, l.created_at)`, sql`l.created_at`);
const dependentsDecided = { ...decision("dependent", sql`'dependent.approved', 'dependent.rejected'`, sql`'dependent.requested'`), school: sql`l.school_id` };
const offers = { from: sql`app.benefits b`, school: sql`b.school_id`, partner: sql`b.partner_id`, benefit: sql`b.id` };
const reviews = decision("benefit", sql`'benefit.review'`, sql`'benefit.create', 'benefit.update'`);
const offersDecided = { ...reviews, from: sql`${reviews.from} join app.benefits b on b.id = l.entity_id`, school: offers.school, partner: offers.partner, benefit: offers.benefit };
const nps = { from: sql`app.nps_responses n`, school: sql`n.school_id`, partner: sql`n.partner_id` };
const answered = { ...nps, at: sql`n.answered_at`, where: sql`n.score is not null` };
const sends = (value?: SQL): FlowSource => ({
  // People open a notice days later.
  recountDays: 14,
  from: sql`app.notification_sends s`, at: sql`s.created_at`, school: sql`s.school_id`, partner: sql`s.partner_id`, benefit: sql`s.benefit_id`, dims: { origem: sql`s.source` }, ...(value ? { value } : {}),
});
const closures = { from: sql`app.account_closure_requests q` };
const closed = { ...closures, at: sql`q.closed_at`, where: sql`q.status in ('concluded', 'cancelled')` };
const events = { from: sql`app.security_events e`, at: sql`e.resolved_at` };

export const FLOWS: Readonly<Record<string, FlowSource>> = {
  "uso.registros": {
    ...uses,
    dims: {
      ...personOfUse, metodo: sql`r.method::text`, oferta: sql`b.offer_type::text`, dia_semana: sql`extract(isodow from ${local})::int::text`, hora: sql`extract(hour from ${local})::int::text`,
      endereco: sql`r.location_id::text`, registro: sql`case when r.offline_validated then 'offline' else 'online' end`,
    },
  },
  "uso.economia": { ...uses, value: cents(sql`r.saved_amount`), dims: { ...personOfUse, oferta: sql`b.offer_type::text` } },
  "uso.compras": { ...uses, where: sql`${uses.where} and r.purchase_amount is not null`, value: cents(sql`r.purchase_amount`) },
  "uso.compras_informadas": { ...uses, where: sql`${uses.where} and r.purchase_amount is not null` },
  "uso.cortesias": { ...uses, where: sql`${uses.where} and r.courtesy`, dims: { motivo: sql`r.courtesy_reason::text` } },
  "uso.cancelados": { ...uses, at: sql`r.cancelled_at`, where: sql`r.status = 'cancelled'`, dims: { quem: sql`case when r.cancelled_by is null then 'dono' else 'atendente' end` } },
  "uso.tempo_cancelar": { ...uses, at: sql`r.cancelled_at`, where: sql`r.status = 'cancelled'`, value: seconds(sql`r.created_at`, sql`r.cancelled_at`) },
  "uso.primeiro": nthUse(1),
  "uso.segundo": nthUse(2),

  "balcao.consultas": {
    from: sql`app.redemption_attempts a`, at: sql`a.created_at`, partner: sql`a.partner_id`, where: sql`a.created_at > now() - interval '89 days'`,
    dims: { metodo: sql`a.method::text`, resultado: sql`case when a.found then 'encontrado' else 'nao_encontrado' end` },
  },
  "balcao.offline_recusados": { ...ofUse, from: sql`app.redemptions r`, at: sql`coalesce(r.synced_at, r.created_at)`, where: sql`r.status = 'offline_invalidated'`, dims: { motivo: sql`r.deny_reason::text` } },
  "balcao.atendentes_dia": {
    from: sql`(select partner_id, staff_id, min(created_at) as created_at from app.redemptions where status = 'approved'
                group by partner_id, staff_id, (created_at at time zone 'America/Sao_Paulo')::date) r`,
    at: sql`r.created_at`, partner: sql`r.partner_id`,
  },
  "balcao.tempo_registro": { ...timed, value: seconds(sql`l.looked_at`, sql`r.created_at`) },
  "balcao.registros_medidos": timed,

  "carteirinhas.cadastradas": { ...members, at: sql`m.created_at` },
  "carteirinhas.novas_ativadas": { ...members, at: sql`m.activated_at` },
  "carteirinhas.tempo_ativar": { ...members, at: sql`m.activated_at`, value: seconds(sql`m.created_at`, sql`m.activated_at`), dims: {} },
  "carteirinhas.encerradas": { ...members, at: sql`m.closed_at`, dims: { ...members.dims, motivo: sql`m.status::text` } },
  "importacoes.planilhas": { ...imports, dims: { tipo: sql`i.kind::text` } },
  "importacoes.linhas": { ...imports, value: sql`i.total` },
  "importacoes.linhas_erro": { ...imports, value: sql`i.failed` },

  "fotos.enviadas": { ...photos, at: sql`p.submitted_at` },
  "fotos.primeira_aprovada": {
    from: sql`(select school_id, member_id, min(reviewed_at) as reviewed_at from app.member_photos where status = 'approved' group by school_id, member_id) p`,
    at: sql`p.reviewed_at`, school: sql`p.school_id`,
  },
  "fotos.decididas": { ...photosDecided, dims: { resultado: sql`p.status::text`, motivo: sql`p.rejection_reason` } },
  "fotos.tempo_decidir": { ...photosDecided, value: seconds(sql`coalesce(p.submitted_at, p.reviewed_at)`, sql`p.reviewed_at`) },

  "solicitacoes.pedidas": { ...requests, at: sql`c.created_at`, dims: { campo: sql`c.field::text` } },
  "solicitacoes.decididas": { ...requestsDecided, dims: { resultado: sql`c.status::text` } },
  "solicitacoes.tempo_decidir": { ...requestsDecided, value: seconds(sql`c.created_at`, sql`c.reviewed_at`) },
  "dependentes.pedidos": { ...dependents, at: sql`d.requested_at` },
  "dependentes.decididos": { ...dependentsDecided, dims: { resultado: sql`split_part(l.action, '.', 2)` } },
  "dependentes.tempo_decidir": { ...dependentsDecided, value: waited },
  "dependentes.removidos": { from: sql`app.audit_logs l`, at: sql`l.created_at`, where: sql`l.action = 'dependent.removed'`, school: sql`l.school_id` },
  "dependentes.vagas_pedidas": { from: sql`app.dependent_slot_requests v`, at: sql`v.created_at`, school: sql`v.school_id` },

  "ofertas.criadas": { ...offers, at: sql`b.created_at`, dims: { oferta: sql`b.offer_type::text` } },
  "ofertas.decididas": { ...offersDecided, dims: { resultado: sql`l.after ->> 'approval'` } },
  "ofertas.tempo_decidir": { ...offersDecided, value: waited },
  "parcerias.mudancas": { from: sql`app.partnership_status_history h`, at: sql`h.changed_at`, where: sql`h.partnership_id is not null`, school: sql`h.school_id`, partner: sql`h.partner_id`, dims: { situacao: sql`h.status` } },

  "nps.perguntas": { ...nps, at: sql`n.created_at` },
  "nps.respostas": { ...answered, dims: { faixa: sql`case when n.score >= 9 then 'promotor' when n.score >= 7 then 'neutro' else 'detrator' end` } },
  "nps.notas": { ...answered, value: sql`n.score` },

  "avisos.envios": sends(),
  "avisos.destinatarios": sends(sql`s.recipients`),
  "avisos.entregues": sends(sql`s.delivered`),
  "avisos.falhas": sends(sql`s.failed`),
  "avisos.exibidos": sends(sql`s.displayed`),
  "avisos.clicados": sends(sql`s.clicked`),
  "avisos.barrados": sends(sql`s.skipped_cap`),
  "avisos.lidos": { from: sql`app.notifications n`, at: sql`n.read_at`, school: sql`n.school_id`, dims: { tipo: sql`n.kind::text` } },

  "clientes.instituicoes_novas": { from: sql`app.schools s`, at: sql`s.created_at`, school: sql`s.id` },
  "clientes.lojas_novas": { from: sql`app.partners p`, at: sql`p.created_at`, partner: sql`p.id` },
  "negocio.recebido": { from: sql`app.payments y join app.subscriptions u on u.id = y.subscription_id`, at: sql`y.paid_at`, where: sql`y.status = 'confirmed'`, school: sql`u.school_id`, value: cents(sql`y.amount`) },

  "suporte.encerramentos": { ...closures, at: sql`q.created_at` },
  "suporte.encerrados": { ...closed, dims: { resultado: sql`q.status` } },
  "suporte.tempo_encerrar": { ...closed, value: seconds(sql`q.created_at`, sql`q.closed_at`) },
  "suporte.cadastros_apagados": { from: sql`app.member_erasures e`, at: sql`e.erased_at`, school: sql`e.school_id`, dims: { motivo: sql`e.reason::text` } },
  "suporte.modo_suporte": { from: sql`app.impersonation_sessions i`, at: sql`i.started_at` },
  "seguranca.verificados": events,
  "seguranca.tempo_verificar": { ...events, value: seconds(sql`e.first_seen_at`, sql`e.resolved_at`) },
  "sistema.emails": { from: sql`app.outbox o`, at: sql`o.processed_at`, where: sql`o.status <> 'pending' and o.created_at > now() - interval '29 days'`, dims: { resultado: sql`o.status::text`, tipo: sql`o.topic` } },
};

import { sql } from "drizzle-orm";
import { cents, type MetricSource } from "./flows";

const today = sql`(now() at time zone 'America/Sao_Paulo')::date`;
const active = { from: sql`app.members m`, school: sql`m.school_id`, dims: { tipo: sql`m.kind::text` } };
const isActive = sql`m.status = 'active'`;
const offers = { from: sql`app.benefits b`, school: sql`b.school_id`, partner: sql`b.partner_id`, benefit: sql`b.id` };
const isLive = sql`b.status = 'active' and b.approval_status = 'approved' and (b.ends_at is null or b.ends_at > now())`;
const partnerships = { from: sql`app.partnerships p`, school: sql`p.school_id`, partner: sql`p.partner_id` };

/** The situation when the job runs (about 3 a.m.), kept as the end of the day before. `clientes.saude*` come from the health score itself. */
export const STOCKS: Readonly<Record<string, MetricSource>> = {
  "uso.parados_60d": { ...active, where: sql`${isActive} and (select max(r.created_at) from app.redemptions r where r.member_id = m.id and r.status = 'approved') < now() - interval '60 days'` },
  "balcao.aparelhos": { from: sql`app.counter_devices d`, partner: sql`d.partner_id`, where: sql`d.revoked_at is null and d.last_used_at > now() - interval '30 days'` },
  "balcao.atendentes": { from: sql`app.partner_staff s`, partner: sql`s.partner_id`, where: sql`s.status = 'active'` },

  "carteirinhas.ativas": { ...active, where: isActive },
  "carteirinhas.com_conta": { ...active, where: sql`${isActive} and m.account_id is not null` },
  "carteirinhas.com_foto": { ...active, where: sql`${isActive} and exists (select 1 from app.member_photos f where f.member_id = m.id and f.status = 'approved' and f.is_current)` },
  "carteirinhas.vencidas": { ...active, where: sql`${isActive} and m.valid_until < ${today}` },
  "carteirinhas.vencem_30d": { ...active, where: sql`${isActive} and m.valid_until between ${today} and ${today} + 30` },
  "carteirinhas.limite": { from: sql`app.schools s`, school: sql`s.id`, where: sql`s.status in ('trial', 'active')`, value: sql`s.member_limit` },

  "fotos.fila": { from: sql`app.member_photos p`, school: sql`p.school_id`, where: sql`p.status = 'pending' and p.is_current` },
  "solicitacoes.fila": { from: sql`app.change_requests c`, school: sql`c.school_id`, where: sql`c.status = 'pending'` },
  "dependentes.fila": { from: sql`app.dependent_links d`, school: sql`d.school_id`, where: sql`d.status = 'pending'` },

  "ofertas.ativas": { ...offers, where: isLive, dims: { oferta: sql`b.offer_type::text` } },
  "ofertas.fila": { ...offers, where: sql`b.status = 'active' and b.approval_status = 'pending'` },
  "ofertas.vencem_7d": { ...offers, where: sql`${isLive} and b.ends_at < now() + interval '7 days'` },
  "ofertas.sem_uso_30d": { ...offers, where: sql`${isLive} and b.created_at < now() - interval '30 days' and not exists (select 1 from app.redemptions r where r.benefit_id = b.id and r.status = 'approved' and r.created_at > now() - interval '30 days')` },

  "parcerias.total": { ...partnerships, dims: { situacao: sql`p.status::text` } },
  "parcerias.sem_uso_30d": { ...partnerships, where: sql`p.status = 'active' and not exists (select 1 from app.redemptions r where r.school_id = p.school_id and r.partner_id = p.partner_id and r.status = 'approved' and r.created_at > now() - interval '30 days')` },

  "avisos.aparelhos": { from: sql`app.push_subscriptions p` },
  "clientes.instituicoes": { from: sql`app.schools s`, school: sql`s.id`, dims: { situacao: sql`s.status::text`, tipo: sql`s.kind::text` } },
  "clientes.lojas": { from: sql`app.partners p`, partner: sql`p.id`, dims: { situacao: sql`p.status::text` } },
  "clientes.redes": { from: sql`app.networks n`, dims: { situacao: sql`n.status::text` } },
  "negocio.previsto": { from: sql`app.schools s join app.plans l on l.id = s.plan_id`, school: sql`s.id`, where: sql`s.status = 'active'`, value: cents(sql`l.monthly_price`) },
  "suporte.encerramentos_fila": { from: sql`app.account_closure_requests q`, where: sql`q.status in ('new', 'in_contact')` },
  "sistema.emails_fila": { from: sql`app.outbox o`, where: sql`o.status = 'pending'` },
};

/** Written by `collectHealthSql`, from the same score the Estatísticas page shows. */
export const HEALTH_METRICS = ["clientes.saude", "clientes.saude_medidas"] as const;

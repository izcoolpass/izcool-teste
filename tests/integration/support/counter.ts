import { randomUUID } from "node:crypto";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import type { Attendant, ConfirmOutcome, CounterDevice, LookupCard, LookupDigests } from "@/modules/counter/application/ports";
import type { CounterTarget } from "@/modules/counter/domain/identifier";
import { confirmSql, lookupSql } from "@/modules/counter/infrastructure/counter-sql";
import { counterDigests } from "@/modules/counter/infrastructure/digests";
import { cpfProtector } from "@/modules/membership/infrastructure/cpf-crypto";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import type { Tx } from "./db";
import { createMember, createPartner, createPartnership, createSchool, hex64 } from "./fixtures";

/** Shared setup of the counter tests (D104): a school, a store with a parceria, attendants, cards and offers. */

const dialect = new PgDialect();
export const executorFor = (tx: Tx): SqlExecutor => ({
  async execute<T extends Record<string, unknown>>(query: SQL): Promise<T[]> {
    const compiled = dialect.sqlToQuery(query);
    return (await tx.unsafe(compiled.sql, compiled.params as never[])) as unknown as T[];
  },
});

export interface CounterWorld {
  school: string;
  partner: string;
  partnership: string;
  device: CounterDevice;
  ana: Attendant;
  bia: Attendant;
}

export async function counterWorld(tx: Tx, options: { mode?: "estimated" | "real"; avgTicket?: number | null; timeZone?: string } = {}): Promise<CounterWorld> {
  const school = await createSchool(tx, { timeZone: options.timeZone ?? "America/Sao_Paulo" });
  await tx`update app.school_settings set value_capture_mode = ${options.mode ?? "estimated"}::app.value_capture_mode where school_id = ${school}`;
  const partner = await createPartner(tx);
  await tx`update app.partners set avg_ticket = ${options.avgTicket === undefined ? 50 : options.avgTicket} where id = ${partner}`;
  const partnership = await createPartnership(tx, school, partner);
  const staff = async (name: string): Promise<Attendant> => {
    const [row] = await tx<{ id: string }[]>`insert into app.partner_staff (partner_id, display_name, pin_digest) values (${partner}, ${name}, ${hex64()}) returning id`;
    return { id: row!.id, name, locationId: null };
  };
  return { school, partner, partnership, device: { accountId: randomUUID(), requestIp: null, partnerId: partner }, ana: await staff("Ana"), bia: await staff("Bia") };
}

/**
 * What the app really computes: the members' CPF digest comes from membership's own protector (the
 * one that writes `members.cpf_digest`) and the lookup digests from the counter's own wiring, so a
 * mismatch between the two domains fails here and not only in production.
 */
export const memberCpfDigest = (cpf: string): string => cpfProtector.digest(cpf);
export const digestsFor = (target: CounterTarget): LookupDigests => ({ input: counterDigests.input(target), cpf: target.kind === "cpf" ? counterDigests.cpf(target.cpf) : null });

export interface CardOptions {
  kind?: "student" | "employee" | "dependent";
  status?: string;
  /** A real CPF: the card stores the real membership digest of it. */
  cpf?: string;
  cpfDigest?: string;
  photo?: "approved" | "none";
  birthDate?: string;
  validUntil?: string | null;
}

/** A card with an approved photo (the photo flow's triggers are bypassed: only the member may submit, only staff may approve). */
export async function card(tx: Tx, school: string, options: CardOptions = {}) {
  const m = await createMember(tx, school, { kind: options.kind ?? "student", ...(options.cpf ? { cpfDigest: memberCpfDigest(options.cpf) } : options.cpfDigest ? { cpfDigest: options.cpfDigest } : {}), ...(options.status ? { status: options.status } : {}) });
  if (options.birthDate) await tx`update app.members set birth_date = ${options.birthDate}::date where id = ${m.id}`;
  if (options.validUntil !== undefined && options.kind !== "employee") await tx`update app.members set valid_until = ${options.validUntil}::date where id = ${m.id}`;
  if (options.photo !== "none") {
    await tx`set local session_replication_role = replica`;
    await tx`insert into app.member_photos (member_id, school_id, storage_path, status, is_current, submitted_at) values (${m.id}, ${school}, ${`${m.id}/${randomUUID()}.webp`}, 'approved', true, now())`;
    await tx`set local session_replication_role = origin`;
  }
  return m;
}

export interface OfferOptions {
  title?: string;
  offerType?: string;
  discountType?: "percent" | "fixed" | "gift" | "combo";
  discountValue?: number | null;
  limitRule?: string;
  limitQty?: number;
  limitScope?: "member" | "family";
  cooldownHours?: number | null;
  maxRedemptions?: number | null;
  weekdays?: number[];
  from?: string | null;
  to?: string | null;
  audience?: "todos" | "alunos" | "funcionarios";
  startsAt?: string | null;
  endsAt?: string | null;
}

export async function offer(tx: Tx, w: Pick<CounterWorld, "partnership" | "school" | "partner">, o: OfferOptions = {}): Promise<string> {
  const discountType = o.discountType ?? "percent";
  const value = o.discountValue === undefined ? (discountType === "gift" || discountType === "combo" ? null : 20) : o.discountValue;
  const [b] = await tx<{ id: string }[]>`
    insert into app.benefits (partnership_id, school_id, partner_id, title, offer_type, discount_type, discount_value, audience, limit_rule, limit_qty, limit_scope, cooldown_hours,
                              max_redemptions, valid_weekdays, valid_from_time, valid_to_time, starts_at, ends_at, approval_status)
    values (${w.partnership}, ${w.school}, ${w.partner}, ${o.title ?? "Almoço 20%"}, ${o.offerType ?? "permanente"}::app.offer_type, ${discountType}::app.discount_type, ${value},
            ${o.audience ?? "todos"}::app.benefit_audience, ${o.limitRule ?? "per_day"}::app.limit_rule, ${o.limitQty ?? 1}, ${o.limitScope ?? "member"}::app.limit_scope, ${o.cooldownHours ?? null},
            ${o.maxRedemptions ?? null}, ${(o.weekdays ?? [0, 1, 2, 3, 4, 5, 6]) as never}::smallint[], ${o.from ?? null}::time, ${o.to ?? null}::time,
            ${o.startsAt ?? null}::timestamptz, ${o.endsAt ?? null}::timestamptz, 'approved')
    returning id`;
  return b!.id;
}

/** Links a dependent to a holder's first slot, with the given link status. */
export async function linkDependent(tx: Tx, school: string, holder: string, dependent: string, status: "approved" | "pending" = "approved") {
  const [slot] = await tx<{ id: string }[]>`select id from app.dependent_slots where holder_member_id = ${holder} order by slot_index limit 1`;
  await tx`insert into app.dependent_links (member_id, school_id, slot_id, holder_member_id, relationship, status, decided_at)
           values (${dependent}, ${school}, ${slot!.id}, ${holder}, 'filho', ${status}::app.dependent_status, ${status === "approved" ? new Date().toISOString() : null})`;
}

/** Looks a card up the way the use case does (real digests); fails the test when the lookup is blocked. */
export async function lookupCards(tx: Tx, w: Pick<CounterWorld, "device" | "ana">, by: { code: string } | { cpf: string }, who: Attendant = w.ana): Promise<LookupCard[]> {
  const target: CounterTarget = "code" in by ? { kind: "member_code", code: by.code } : { kind: "cpf", cpf: by.cpf };
  const out = await lookupSql(executorFor(tx), w.device, who, target, digestsFor(target));
  if ("blocked" in out) throw new Error("unexpectedly blocked");
  return out.cards;
}

export interface ConfirmExtra {
  who?: Attendant;
  purchaseCents?: number | null;
  courtesy?: boolean;
  photoChecked?: boolean;
}

export const confirmUse = (tx: Tx, w: Pick<CounterWorld, "device" | "ana">, memberId: string, benefitId: string, extra: ConfirmExtra = {}): Promise<ConfirmOutcome> =>
  confirmSql(executorFor(tx), w.device, extra.who ?? w.ana, {
    memberId, benefitId, method: "member_code", photoChecked: extra.photoChecked ?? true, purchaseCents: extra.purchaseCents ?? null, courtesy: extra.courtesy ?? false,
  });

export const verdictOf = (c: LookupCard, benefitId: string) => c.offers.find((o) => o.benefitId === benefitId)!.verdict;
export const usesCounted = async (tx: Tx, benefitId: string) => (await tx`select redemptions_count as n from app.benefits where id = ${benefitId}`)[0]!.n as number;
export const redemptionIdOf = (outcome: ConfirmOutcome): string => {
  if (!("approved" in outcome) || !outcome.approved) throw new Error(`expected an approved use, got ${JSON.stringify(outcome)}`);
  return outcome.redemptionId;
};

/** Another store-to-school link for the same store, with its own school (own time zone) and status. */
export async function secondSchool(tx: Tx, w: Pick<CounterWorld, "partner">, options: { timeZone?: string; status?: "pending" | "active" } = {}) {
  const school = await createSchool(tx, { timeZone: options.timeZone ?? "America/Manaus" });
  const partnership = await createPartnership(tx, school, w.partner, options.status ?? "active");
  return { school, partnership, partner: w.partner };
}

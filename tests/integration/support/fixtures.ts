import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Tx } from "./db";

/** Fixture builders. They run as the table owner inside the rolled-back test transaction. */
const hex64 = () => createHash("sha256").update(randomBytes(16)).digest("hex");
const tag = () => randomBytes(3).toString("hex");

export async function createSchool(tx: Tx, options: { prefix?: string; limit?: number; networkId?: string | null; timeZone?: string } = {}) {
  const t = tag();
  const prefix = options.prefix ?? `T${t.slice(0, 5).toUpperCase()}`;
  const [school] = await tx<{ id: string }[]>`
    insert into app.schools (plan_id, name, slug, member_code_prefix, member_limit, network_id, status, time_zone)
    values ('essencial', ${`Escola ${t}`}, ${`escola-${t}`}, ${prefix.replace(/[^A-Z0-9]/g, "").slice(0, 6)}, ${options.limit ?? 200},
            ${options.networkId ?? null}, 'active', ${options.timeZone ?? "America/Sao_Paulo"})
    returning id`;
  await tx`insert into app.school_settings (school_id) values (${school!.id})`;
  return school!.id;
}

export async function createNetwork(tx: Tx) {
  const t = tag();
  const [n] = await tx<{ id: string }[]>`insert into app.networks (name, slug) values (${`Rede ${t}`}, ${`rede-${t}`}) returning id`;
  return n!.id;
}

export async function createAccount(tx: Tx, authUserId: string, status: "active" | "invited" | "suspended" = "active") {
  await tx`insert into app.accounts (id, full_name, email, status) values (${authUserId}, ${"Pessoa " + tag()}, ${`${tag()}@acc.test`}, ${status})`;
  return authUserId;
}

export async function assignRole(
  tx: Tx,
  accountId: string,
  role: "super_admin" | "network_admin" | "school_admin" | "school_staff" | "partner_owner",
  scope: { schoolId?: string; networkId?: string; partnerId?: string } = {},
) {
  await tx`insert into app.role_assignments (account_id, role, school_id, network_id, partner_id)
           values (${accountId}, ${role}, ${scope.schoolId ?? null}, ${scope.networkId ?? null}, ${scope.partnerId ?? null})`;
}

export async function createMember(
  tx: Tx,
  schoolId: string,
  options: { kind?: "student" | "employee" | "dependent"; accountId?: string | null; status?: string; cpfDigest?: string } = {},
) {
  const [m] = await tx<{ id: string; member_code: string }[]>`
    insert into app.members (school_id, kind, full_name, cpf_digest, cpf_ciphertext, birth_date, account_id, status)
    values (${schoolId}, ${options.kind ?? "student"}, ${"Aluno " + tag()}, ${options.cpfDigest ?? hex64()}, ${"v1:k1:" + randomUUID()},
            '2005-05-05', ${options.accountId ?? null}, ${options.status ?? "active"})
    returning id, member_code`;
  return m!;
}

export async function createPartner(tx: Tx, status: "pending" | "active" = "active") {
  const [p] = await tx<{ id: string }[]>`
    insert into app.partners (trade_name, category_id, status, avg_ticket) values (${"Loja " + tag()}, 'alimentacao', ${status}, 50) returning id`;
  return p!.id;
}

export async function createPartnership(tx: Tx, schoolId: string, partnerId: string, status: "pending" | "active" = "active") {
  const [p] = await tx<{ id: string }[]>`
    insert into app.partnerships (school_id, partner_id, status) values (${schoolId}, ${partnerId}, ${status}) returning id`;
  return p!.id;
}

export async function createStaff(tx: Tx, partnerId: string) {
  const [s] = await tx<{ id: string }[]>`
    insert into app.partner_staff (partner_id, display_name, pin_digest) values (${partnerId}, ${"Atendente " + tag()}, ${hex64()}) returning id`;
  return s!.id;
}

export async function createBenefit(tx: Tx, partnershipId: string, schoolId: string, partnerId: string, extra: { offerType?: string } = {}) {
  const [b] = await tx<{ id: string }[]>`
    insert into app.benefits (partnership_id, school_id, partner_id, title, discount_type, discount_value, offer_type, approval_status)
    values (${partnershipId}, ${schoolId}, ${partnerId}, 'Almoço 20%', 'percent', 20, ${extra.offerType ?? "permanente"}, 'approved')
    returning id`;
  return b!.id;
}

export { hex64 };

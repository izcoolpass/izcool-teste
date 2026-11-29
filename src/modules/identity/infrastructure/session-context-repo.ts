import "server-only";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { brand } from "@/shared/config/brand";
import { withUserTransaction } from "@/shared/infrastructure/db/session";
import type { AuthClaims, SessionContext } from "../application/ports";
import { CLIENT_KINDS } from "@/shared/domain/client-terms";
import { guardianScopeName, STAFF_ROLES, type Profile } from "../domain/profiles";

const uuid = z.uuid();
/** D143: absent before the migration, so a school. */
const clientKind = z.enum(CLIENT_KINDS).default("school");
/** D144: only dependent cards have a holder (absent before the migration: none). */
const holderKind = z.enum(["student", "employee"]).nullable().default(null);
const contextSchema = z.object({
  account: z.object({
    id: uuid,
    full_name: z.string(),
    email: z.string(),
    status: z.enum(["invited", "active", "suspended"]),
    mfa_required: z.boolean(),
  }),
  session_live: z.boolean(),
  roles: z.array(
    z.object({
      id: uuid,
      role: z.enum(STAFF_ROLES),
      network_id: uuid.nullable(),
      school_id: uuid.nullable(),
      partner_id: uuid.nullable(),
      scope_name: z.string().nullable(),
      client_kind: z.enum(CLIENT_KINDS).nullable().default(null),
    }),
  ),
  cards: z.array(
    z.object({
      id: uuid,
      kind: z.enum(["student", "employee", "dependent"]),
      status: z.enum(["active", "suspended", "cancelled", "graduated", "dismissed"]),
      school_id: uuid,
      scope_name: z.string(),
      client_kind: clientKind,
      holder_kind: holderKind,
    }),
  ),
  /** D134: open wards of a responsável (absent before the migration: none). */
  guardians: z
    .array(
      z.object({
        id: uuid,
        member_id: uuid,
        school_id: uuid,
        status: z.enum(["active", "suspended", "cancelled", "graduated", "dismissed"]),
        first_name: z.string(),
        scope_name: z.string(),
        client_kind: clientKind,
      }),
    )
    .default([]),
  /** D144: approved minor dependents of the caller's own card (absent before the migration: none). */
  dependents: z
    .array(
      z.object({
        id: uuid,
        school_id: uuid,
        status: z.enum(["active", "suspended", "cancelled", "graduated", "dismissed"]),
        first_name: z.string(),
        scope_name: z.string(),
        client_kind: clientKind,
        holder_kind: z.enum(["student", "employee"]).default("student"),
      }),
    )
    .default([]),
});

/** Pure: raw JSON from `app.my_session_context` → typed context. Malformed ⇒ throws (fail closed). */
export function parseSessionContext(raw: unknown): SessionContext | null {
  if (raw === null || raw === undefined) return null;
  const data = contextSchema.parse(raw);
  const profiles: Profile[] = [
    ...data.roles.map((r) => ({
      kind: "role" as const,
      id: r.id,
      role: r.role,
      schoolId: r.school_id,
      partnerId: r.partner_id,
      networkId: r.network_id,
      scopeName: r.scope_name ?? brand.name,
      clientKind: r.school_id ? (r.client_kind ?? "school") : null,
    })),
    ...data.cards.map((c) => ({ kind: "card" as const, id: c.id, memberKind: c.kind, status: c.status, schoolId: c.school_id, scopeName: c.scope_name, clientKind: c.client_kind, holderKind: c.holder_kind })),
    ...data.guardians.map((g) => ({
      kind: "guardian" as const, id: g.id, memberId: g.member_id, schoolId: g.school_id, memberStatus: g.status, firstName: g.first_name,
      scopeName: guardianScopeName(g.first_name, g.scope_name), clientKind: g.client_kind,
    })),
    ...data.dependents.map((d) => ({
      kind: "dependent" as const, id: d.id, memberId: d.id, schoolId: d.school_id, memberStatus: d.status, firstName: d.first_name,
      scopeName: guardianScopeName(d.first_name, d.scope_name), clientKind: d.client_kind, holderKind: d.holder_kind,
    })),
  ];
  return {
    account: {
      id: data.account.id,
      fullName: data.account.full_name,
      email: data.account.email,
      status: data.account.status,
      mfaRequired: data.account.mfa_required,
    },
    sessionLive: data.session_live,
    profiles,
  };
}

/** One round trip per request, as the user (RLS applies): account, session liveness, profiles. */
export async function loadSessionContext(claims: AuthClaims): Promise<SessionContext | null> {
  const rows = await withUserTransaction({ accountId: claims.accountId }, (tx) =>
    tx.execute<{ context: unknown }>(sql`select app.my_session_context(${claims.sessionId}::uuid) as context`),
  );
  return parseSessionContext(rows[0]?.context ?? null);
}

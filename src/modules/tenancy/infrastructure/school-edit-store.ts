import "server-only";
import { sql } from "drizzle-orm";
import { auditHistory } from "@/shared/infrastructure/db/audit-history";
import { executorOf } from "@/shared/infrastructure/db/executor";
import { withUserTransaction } from "@/shared/infrastructure/db/session";
import type { SchoolEditStore, SchoolEditView } from "../application/edit-ports";
import { SCHOOL_EDIT_ACTIONS, toSchoolEditEntry } from "../domain/school-edit";
import { editSchoolSql } from "./school-edit-sql";

const n = (v: unknown) => Number(v ?? 0);

/** A unique violation on slug or prefix → the field it belongs to; null for anything else. */
function conflictOf(error: unknown): Record<string, string[]> | null {
  const e = ((error as { cause?: unknown })?.cause ?? error) as { code?: string; constraint_name?: string };
  if (e.code !== "23505") return null;
  if (e.constraint_name === "schools_slug_key") return { slug: ["Este identificador já é de outra escola."] };
  if (e.constraint_name === "schools_member_code_prefix_key") return { memberCodePrefix: ["Este prefixo já é de outra escola."] };
  return null;
}

/** Every statement runs as the super admin's own session, so RLS, column grants and guard triggers stand under the use case. */
export const schoolEditStore: SchoolEditStore = {
  async edit(request, decide, actor) {
    try {
      return await withUserTransaction({ accountId: actor.accountId, requestIp: actor.requestIp ?? undefined }, (tx) => editSchoolSql(executorOf(tx), request, decide));
    } catch (error) {
      const conflicts = conflictOf(error);
      if (conflicts) return { conflicts };
      throw error;
    }
  },

  async view(viewer, schoolId): Promise<SchoolEditView | null> {
    return withUserTransaction(viewer, async (tx) => {
      const [[s], plans, networks] = await Promise.all([
        tx.execute<Record<string, unknown>>(sql`
          select s.id, s.kind::text as kind, s.name, s.city, s.state::text as state, s.plan_id, s.network_id::text as network_id, st.whatsapp_number as whatsapp,
                 s.member_limit, s.slug, s.member_code_prefix, s.status::text as status,
                 (select count(*)::int from app.members m where m.school_id = s.id and m.kind in ('student', 'employee') and m.status = 'active') as active_members,
                 (select count(*)::int from app.members m where m.school_id = s.id) as total_members
            from app.schools s left join app.school_settings st on st.school_id = s.id
           where s.id = ${schoolId}::uuid`),
        tx.execute<{ id: string; name: string; max_members: number }>(sql`select id, name, max_members from app.plans order by sort_order`),
        tx.execute<{ id: string; name: string }>(sql`
          select n.id::text as id, n.name from app.networks n
           where n.status = 'active' or n.id = (select network_id from app.schools where id = ${schoolId}::uuid)
           order by n.name`),
      ]);
      if (!s) return null;
      return {
        id: String(s.id), kind: s.kind === "company" ? "company" : "school", name: String(s.name), city: (s.city as string | null) ?? null, state: (s.state as string | null) ?? null,
        planId: String(s.plan_id), networkId: (s.network_id as string | null) ?? null, whatsapp: (s.whatsapp as string | null) ?? null,
        memberLimit: n(s.member_limit), slug: String(s.slug), memberCodePrefix: String(s.member_code_prefix), status: String(s.status),
        activeMembers: n(s.active_members), totalMembers: n(s.total_members),
        plans: plans.map((p) => ({ id: p.id, name: p.name, maxMembers: n(p.max_members) })),
        networks: networks.map((r) => ({ id: r.id, name: r.name })),
      };
    });
  },

  async history(viewer, schoolId) {
    return (await auditHistory(viewer, "school", schoolId, SCHOOL_EDIT_ACTIONS)).map(toSchoolEditEntry);
  },
};

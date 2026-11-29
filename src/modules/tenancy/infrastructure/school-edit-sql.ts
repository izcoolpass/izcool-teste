import { sql, type SQL } from "drizzle-orm";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import type { SchoolEditOutcome } from "../application/edit-ports";
import type { EditableSchool, SchoolChanges, SchoolEditFacts, SchoolEditPlan } from "../domain/school-edit";

type Row = {
  kind: "school" | "company"; name: string; city: string | null; state: string | null; plan_id: string; network_id: string | null; whatsapp: string | null;
  member_limit: number; slug: string; member_code_prefix: string; active_members: number; total_members: number;
};

const toEditable = (r: Row): EditableSchool => ({
  kind: r.kind, name: r.name, city: r.city, state: r.state, planId: r.plan_id, networkId: r.network_id, whatsapp: r.whatsapp,
  memberLimit: Number(r.member_limit), slug: r.slug, memberCodePrefix: r.member_code_prefix,
});

function schoolSets(c: SchoolChanges): SQL[] {
  const sets: SQL[] = [];
  if (c.kind !== undefined) sets.push(sql`kind = ${c.kind}::app.client_kind`);
  if (c.name !== undefined) sets.push(sql`name = ${c.name}`);
  if (c.city !== undefined) sets.push(sql`city = ${c.city}`);
  if (c.state !== undefined) sets.push(sql`state = ${c.state}`);
  if (c.planId !== undefined) sets.push(sql`plan_id = ${c.planId}`);
  if (c.networkId !== undefined) sets.push(sql`network_id = ${c.networkId}::uuid`);
  if (c.memberLimit !== undefined) sets.push(sql`member_limit = ${c.memberLimit}`);
  if (c.slug !== undefined) sets.push(sql`slug = ${c.slug}`);
  if (c.memberCodePrefix !== undefined) sets.push(sql`member_code_prefix = ${c.memberCodePrefix}`);
  return sets;
}

/**
 * D133 — one support edit inside the caller's transaction, which runs as the super admin's own
 * session: RLS (`schools_update`), the column grants and the identity guard re-check every statement.
 * A taken slug or prefix raises 23505 (the store maps it to a field error).
 */
export async function editSchoolSql(
  tx: SqlExecutor,
  req: { schoolId: string; reason: string },
  decide: (current: EditableSchool, facts: SchoolEditFacts) => SchoolEditPlan,
): Promise<Exclude<SchoolEditOutcome, { conflicts: unknown }>> {
  const [row] = await tx.execute<Row>(sql`
    select s.kind::text as kind, s.name, s.city, s.state::text as state, s.plan_id, s.network_id::text as network_id, st.whatsapp_number as whatsapp,
           s.member_limit, s.slug, s.member_code_prefix,
           (select count(*)::int from app.members m where m.school_id = s.id and m.kind in ('student', 'employee') and m.status = 'active') as active_members,
           (select count(*)::int from app.members m where m.school_id = s.id) as total_members
      from app.schools s left join app.school_settings st on st.school_id = s.id
     where s.id = ${req.schoolId}::uuid
       for update of s`);
  if (!row) return "not_found";
  const [plans, networks] = await Promise.all([
    tx.execute<{ id: string; name: string }>(sql`select id, name from app.plans`),
    tx.execute<{ id: string; name: string }>(sql`select id::text as id, name from app.networks`),
  ]);
  const names = (rows: ReadonlyArray<{ id: string; name: string }>) => Object.fromEntries(rows.map((r) => [r.id, r.name]));
  const facts: SchoolEditFacts = { activeMembers: Number(row.active_members), totalMembers: Number(row.total_members), planNames: names(plans), networkNames: names(networks) };

  const plan = decide(toEditable(row), facts);
  if (!plan.ok) return { refusal: plan };

  const sets = schoolSets(plan.changes);
  if (sets.length > 0) {
    const updated = await tx.execute(sql`update app.schools set ${sql.join(sets, sql`, `)} where id = ${req.schoolId}::uuid returning id`);
    if (updated.length === 0) return "not_found";
  }
  if (plan.changes.whatsapp !== undefined) {
    await tx.execute(sql`insert into app.school_settings (school_id, whatsapp_number) values (${req.schoolId}::uuid, ${plan.changes.whatsapp})
      on conflict (school_id) do update set whatsapp_number = excluded.whatsapp_number`);
  }
  await tx.execute(sql`select app.write_audit('support.school_update', 'school', ${req.schoolId}::uuid, ${req.schoolId}::uuid, null,
    ${JSON.stringify(plan.before)}::text::jsonb, ${JSON.stringify(plan.after)}::text::jsonb, ${req.reason})`);
  return { changed: Object.keys(plan.after) };
}

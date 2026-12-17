import { randomUUID } from "node:crypto";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { GuardianDraft, GuardianPlan } from "@/modules/guardianship";
import { applyGuardianLinksSql, loadGuardianFactsSql } from "@/modules/guardianship/infrastructure/guardian-batch-sql";
import { planGuardians } from "@/modules/guardianship/domain/import-guardians";
import { activateGuardianships } from "@/modules/identity/infrastructure/identity-sql";
import { planImport, withGuardianWork, type ValidRow } from "@/modules/membership/domain/import-plan";
import { memberInput } from "@/modules/membership/domain/member";
import { applyPlanSql, loadSnapshotSql, lockSchoolImports } from "@/modules/membership/infrastructure/import-sql";
import { closeDatabase } from "@/shared/infrastructure/db/connection";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { testUserIds } from "../support/auth-users";
import { asUser, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createMember, createSchool, hex64 } from "../support/fixtures";

let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(async () => {
  await closeDatabase();
  await sql.end({ timeout: 2 });
});

const dialect = new PgDialect();
const executorFor = (tx: Tx): SqlExecutor => ({
  async execute<T extends Record<string, unknown>>(query: SQL): Promise<T[]> {
    const compiled = dialect.sqlToQuery(query);
    return (await tx.unsafe(compiled.sql, compiled.params as never[])) as unknown as T[];
  },
});

/** The privileged connection as the app opens it: owner role, the actor in the JWT sub claim (the audit author). */
async function asSystem<T>(tx: Tx, accountId: string, work: (sp: Tx) => Promise<T>): Promise<T> {
  return tx.savepoint(async (sp) => {
    await sp`select set_config('request.jwt.claim.sub', ${accountId}, true)`;
    const result = await work(sp as unknown as Tx);
    await sp`select set_config('request.jwt.claim.sub', '', true)`;
    return result;
  }) as Promise<T>;
}

const schema = memberInput("2026-11-24", { validUntilRequired: false });
function row(line: number, guardians: GuardianDraft[], birthDate = "2014-03-14"): ValidRow {
  const input = schema.parse({
    kind: "student", fullName: `Aluno Numero${line}`, cpf: "529.982.247-25", birthDate, email: "", phone: "", enrollmentCode: "", course: "", classGroup: "", validUntil: "",
  });
  return { line, digest: hex64(), input, guardians };
}
const guardian = (email: string, name = "Carla Souza", slot: 1 | 2 = 1): GuardianDraft => ({ slot, name, email, relationship: "mother" });

async function world(tx: Tx) {
  const [staff, existing, fresh, other] = users as [string, string, string, string];
  const school = await createSchool(tx);
  await createAccount(tx, staff);
  await createAccount(tx, existing);
  await assignRole(tx, staff, "school_staff", { schoolId: school });
  const [acc] = await tx<{ email: string }[]>`select email::text as email from app.accounts where id = ${existing}`;
  return { staff, existing, existingEmail: acc!.email, fresh, other, school };
}
type World = Awaited<ReturnType<typeof world>>;

/** What the apply transaction of a student sheet with guardians does: staff phase, system phase, staff phase, system phase. */
async function runImport(tx: Tx, w: World, rows: ValidRow[], newAccountIds = new Map<string, string>()) {
  const meta = { kind: "student" as const, mode: "upsert" as const, filename: "turma.csv" };
  const first = await asUser(tx, w.staff, async (sp) => {
    const exec = executorFor(sp);
    await lockSchoolImports(exec, w.school);
    const snapshot = await loadSnapshotSql(exec, w.school, "student", "upsert", rows);
    return planImport({ kind: "student", mode: "upsert", updateSuspended: false, total: rows.length, rows, errors: [], snapshot });
  });
  const memberIds = first.guardianTargets.flatMap((t) => (t.memberId ? [t.memberId] : []));
  const emails = [...new Set(first.guardianTargets.flatMap((t) => t.drafts.map((d) => d.email)))];
  const guardianPlan = await asSystem(tx, w.staff, async (sp) =>
    planGuardians(first.guardianTargets, await loadGuardianFactsSql(executorFor(sp), w.school, memberIds, emails), { demo: false }),
  );
  const plan = withGuardianWork(first, guardianPlan.links.length);
  if (plan.blocked) return { plan, guardianPlan, jobId: null, result: null };
  const sealed = new Map(rows.map((r) => [r.digest, `v1:k1:${randomUUID()}`]));
  const jobId = await asUser(tx, w.staff, (sp) => applyPlanSql(executorFor(sp), w.school, { ...meta, mode: "upsert" }, plan, sealed, w.staff));
  const result = await asSystem(tx, w.staff, async (sp) => {
    const newKeys = guardianPlan.links.flatMap((l) => (l.memberId ? [] : [l.targetKey]));
    const created = newKeys.length === 0 ? [] : await sp<{ id: string; cpf_digest: string }[]>`select id, cpf_digest from app.members where school_id = ${w.school} and cpf_digest = any(${newKeys})`;
    return applyGuardianLinksSql(executorFor(sp), { schoolId: w.school, actorAccountId: w.staff, jobId }, guardianPlan, new Map(created.map((c) => [c.cpf_digest, c.id])), newAccountIds);
  });
  return { plan, guardianPlan, jobId, result };
}

const linksOf = (tx: Tx, accountId: string) =>
  tx<{ status: string; first: string }[]>`select g.status, split_part(m.full_name, ' ', 1) as first from app.guardianships g join app.members m on m.id = g.member_id where g.guardian_account_id = ${accountId} order by m.full_name`;

describe("student import with guardians (D135)", () => {
  it("siblings share an EXISTING active account: both links active at once, ONE notice listing both, no invite", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const rows = [row(2, [guardian(w.existingEmail)]), row(3, [guardian(w.existingEmail)])];
      const out = await runImport(tx, w, rows);
      expect(out.result).toMatchObject({ linksActive: 2, linksInvited: 0, accountsCreated: 0, notices: 1, invites: 0, skipped: 0 });
      expect(await linksOf(tx, w.existing)).toEqual([{ status: "active", first: "Aluno" }, { status: "active", first: "Aluno" }]);
      const notices = await tx<{ payload: { data: { childFirstName: string; childCount: string } } }[]>`select payload from app.outbox where topic = 'email.notice' and payload->>'kind' = 'guardian_linked' and created_at >= now()`;
      expect(notices).toHaveLength(1);
      expect(notices[0]!.payload.data).toMatchObject({ childFirstName: "Aluno", childCount: "2" });
      expect(await tx`select 1 from app.outbox where topic = 'auth.invite' and created_at >= now()`).toHaveLength(0);
      const [wards] = await asUser(tx, w.existing, (sp) => sp<{ n: number }[]>`select count(*)::int as n from app.my_guarded_member_ids()`);
      expect(wards!.n).toBe(2);
    }));

  it("a NEW e-mail creates ONE invited account and ONE invite for the siblings; accepting it activates every link", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const rows = [row(2, [guardian("novo.pai@exemplo.com", "Paulo Silva")]), row(3, [guardian("Novo.Pai@exemplo.com", "Paulo Silva")])];
      const out = await runImport(tx, w, rows, new Map([["novo.pai@exemplo.com", w.fresh]]));
      expect(out.result).toMatchObject({ linksActive: 0, linksInvited: 2, accountsCreated: 1, notices: 0, invites: 1 });
      expect(await tx`select status::text as status, email::text as email from app.accounts where id = ${w.fresh}`).toEqual([{ status: "invited", email: "novo.pai@exemplo.com" }]);
      const invites = await tx`select payload from app.outbox where topic = 'auth.invite' and payload->>'account_id' = ${w.fresh} and status = 'pending'`;
      expect(invites).toHaveLength(1);

      await tx`update app.accounts set status = 'active' where id = ${w.fresh}`;
      expect(await asSystem(tx, w.fresh, (sp) => activateGuardianships(executorFor(sp), w.fresh))).toBe(2);
      expect(await linksOf(tx, w.fresh)).toEqual([{ status: "active", first: "Aluno" }, { status: "active", first: "Aluno" }]);
    }));

  it("an address whose account could not be prepared skips its links instead of failing the import", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const out = await runImport(tx, w, [row(2, [guardian("sem.conta@exemplo.com")])]);
      expect(out.result).toMatchObject({ linksActive: 0, linksInvited: 0, skipped: 1 });
      expect(await tx`select 1 from app.guardianships where school_id = ${w.school}`).toHaveLength(0);
      expect(await tx`select 1 from app.members where school_id = ${w.school}`).toHaveLength(1);
    }));

  it("one aggregated audit row with counts only: no name, e-mail or student id of any link", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const out = await runImport(tx, w, [row(2, [guardian(w.existingEmail, "Carla Souza")])]);
      const audits = await tx`select action, entity, entity_id, actor_account_id, after from app.audit_logs where action = 'guardianship.import_linked'`;
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({ entity: "import_job", entity_id: out.jobId, actor_account_id: w.staff });
      expect(audits[0]!.after).toMatchObject({ links_active: 1, links_invited: 0, accounts_created: 0, notices: 1, invites: 0, skipped: 0 });
      const dump = JSON.stringify(audits);
      expect(dump).not.toContain("Carla");
      expect(dump).not.toContain(w.existingEmail);
    }));

  it("existing students: a link to the same account is unchanged, a third guardian is refused with a warning, a second import adds nothing", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const [a, b, c] = [row(2, []), row(3, []), row(4, [])];
      await runImport(tx, w, [a, b, c].map((r) => ({ ...r, guardians: [guardian(w.existingEmail)] })));
      // The same sheet again: every member and link is already there.
      const again = await runImport(tx, w, [a, b, c].map((r) => ({ ...r, guardians: [guardian(w.existingEmail)] })));
      expect(again.guardianPlan.links).toEqual([]);
      expect(again.guardianPlan.warnings).toEqual([]);
      expect(again.plan.blocked).toBe("nothing_to_do");

      // Student `b` already has two OTHER live guardians: the sheet's guardian is the third.
      const [memberB] = await tx<{ id: string }[]>`select id from app.members where school_id = ${w.school} and cpf_digest = ${b.digest}`;
      await tx`delete from app.guardianships where member_id = ${memberB!.id}`;
      for (const accountId of [w.fresh, w.other]) {
        await createAccount(tx, accountId);
        await tx`insert into app.guardianships (school_id, member_id, guardian_account_id, guardian_name, relationship, status, activated_at)
          values (${w.school}, ${memberB!.id}, ${accountId}, 'Outro Responsavel', 'other', 'active', now())`;
      }
      const third = await runImport(tx, w, [{ ...b, guardians: [guardian(w.existingEmail)] }]);
      expect(third.guardianPlan.links).toEqual([]);
      expect(third.guardianPlan.warnings).toEqual([{ line: 3, name: "Aluno Numero3", message: expect.stringContaining("já tem 2 responsáveis") }]);
    }));

  it("a guardian e-mail that belongs to the student's own account is skipped; an adult student takes no guardian", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const self = await createMember(tx, w.school, { accountId: w.existing });
      await tx`update app.members set birth_date = '2014-03-14', cpf_digest = ${hex64()} where id = ${self.id}`;
      const [digest] = await tx<{ cpf_digest: string }[]>`select cpf_digest from app.members where id = ${self.id}`;
      const own: ValidRow = { ...row(2, [guardian(w.existingEmail)]), digest: digest!.cpf_digest };
      const out = await runImport(tx, w, [own, row(3, [guardian(w.existingEmail)], "2000-01-01")]);
      expect(out.guardianPlan.links).toEqual([]);
      expect(out.guardianPlan.warnings.map((x) => x.message)).toEqual([expect.stringContaining("próprio aluno"), expect.stringContaining("18 anos")]);
    }));

  it("another school's student is never linked: the facts and the links are scoped to the school of the import", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const otherSchool = await createSchool(tx);
      const foreign = await createMember(tx, otherSchool);
      await tx`update app.members set birth_date = '2014-03-14' where id = ${foreign.id}`;
      const facts = await asSystem(tx, w.staff, (sp) => loadGuardianFactsSql(executorFor(sp), w.school, [foreign.id], [w.existingEmail]));
      expect(facts.liveLinks.size).toBe(0);
      const plan: GuardianPlan = {
        links: [{ targetKey: "k", line: 2, memberId: foreign.id, studentFirstName: "X", accountKey: w.existingEmail, email: w.existingEmail, name: "Carla", relationship: "mother" }],
        accounts: [{ key: w.existingEmail, email: w.existingEmail, name: "Carla", accountId: w.existing, mode: "activate" }],
        warnings: [],
      };
      await expect(
        asSystem(tx, w.staff, (sp) => applyGuardianLinksSql(executorFor(sp), { schoolId: w.school, actorAccountId: w.staff, jobId: randomUUID() }, plan, new Map(), new Map())),
      ).rejects.toThrow();
    }));

  it("the member part can run as the staff session inside a privileged transaction and come back to the owner role (RESET ROLE)", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await tx.savepoint(async (sp) => {
        const [before] = await sp<{ r: string }[]>`select current_user as r`;
        await sp`select set_config('role', 'authenticated', true), set_config('request.jwt.claims', ${JSON.stringify({ sub: w.staff, role: "authenticated" })}, true)`;
        const [staff] = await sp<{ r: string }[]>`select current_user as r`;
        await sp`reset role`;
        const [after] = await sp<{ r: string }[]>`select current_user as r`;
        expect(staff!.r).toBe("authenticated");
        expect(after!.r).toBe(before!.r);
        expect(before!.r).not.toBe("authenticated");
      });
    }));
});

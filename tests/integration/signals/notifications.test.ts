import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ScopedHolder, ScopedStaff } from "@/modules/dependents/application/ports";
import type { DependentDraft } from "@/modules/dependents/domain/dependent";
import { approveDependentSql, rejectDependentSql } from "@/modules/dependents/infrastructure/decision-sql";
import { requestDependentSql } from "@/modules/dependents/infrastructure/dependent-sql";
import type { Cpf } from "@/shared/domain/cpf";
import { closeDatabase } from "@/shared/infrastructure/db/connection";
import { testUserIds } from "../support/auth-users";
import { executorFor } from "../support/counter";
import { asUser, expectPgError, PERMISSION_DENIED, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createMember, createNetwork, createSchool, hex64 } from "../support/fixtures";

/** D145 — the automatic notices ride the decision's own transaction (database triggers); the school notice is one definer function. */

let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(async () => {
  await closeDatabase();
  await sql.end({ timeout: 2 });
});

async function asSystem<T>(tx: Tx, accountId: string, work: (sp: Tx) => Promise<T>): Promise<T> {
  return tx.savepoint(async (sp) => {
    await sp`select set_config('request.jwt.claim.sub', ${accountId}, true)`;
    const result = await work(sp as unknown as Tx);
    await sp`select set_config('request.jwt.claim.sub', '', true)`;
    return result;
  }) as Promise<T>;
}

async function world(tx: Tx) {
  const [admin, staff, owner, guardianA, guardianB, other, outsider] = users as [string, string, string, string, string, string, string];
  const school = await createSchool(tx);
  const elsewhere = await createSchool(tx);
  for (const id of [admin, staff, owner, guardianA, guardianB, other, outsider]) await createAccount(tx, id);
  await assignRole(tx, admin, "school_admin", { schoolId: school });
  await assignRole(tx, staff, "school_staff", { schoolId: school });
  await assignRole(tx, outsider, "school_admin", { schoolId: elsewhere });
  await tx`update app.school_settings set dependents_enabled = true where school_id = ${school}`;
  const adult = await createMember(tx, school, { accountId: owner });
  const employee = await createMember(tx, school, { kind: "employee", accountId: other });
  const minor = await createMember(tx, school, {});
  await tx`update app.members set birth_date = (now() - interval '10 years')::date where id = ${minor.id}`;
  for (const g of [guardianA, guardianB]) {
    await tx`insert into app.guardianships (school_id, member_id, guardian_account_id, guardian_name, relationship, status, activated_at)
      values (${school}, ${minor.id}, ${g}, 'Responsável', 'other', 'active', now())`;
  }
  return { admin, staff, owner, guardianA, guardianB, other, outsider, school, elsewhere, adult, employee, minor };
}
type World = Awaited<ReturnType<typeof world>>;

const inbox = (tx: Tx, accountId: string) =>
  tx<{ kind: string; title: string; body: string; deep_link: string | null }[]>`select kind::text, title, body, deep_link from app.notifications where account_id = ${accountId} order by created_at, title`;

describe("who is told about a card", () => {
  it("the own account, once; the guardians of a minor with the 'Carteirinha de' head; nobody twice", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await tx`update app.members set account_id = ${w.guardianA} where id = ${w.minor.id}`; // the minor logs in AND is guarded by guardianA: still one notice
      await tx`update app.members set status = 'suspended' where id = ${w.minor.id}`;
      const own = await inbox(tx, w.guardianA);
      expect(own).toHaveLength(1);
      expect(own[0]?.title).toBe("Carteirinha suspensa");
      const other = await inbox(tx, w.guardianB);
      expect(other).toHaveLength(1);
      expect(other[0]?.title).toBe("Carteirinha de Aluno: Carteirinha suspensa");
      expect(other[0]?.deep_link).toBe("/carteirinha");
    }));

  it("an adult card tells only its own account, and reactivation tells again", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await tx`update app.members set status = 'suspended' where id = ${w.adult.id}`;
      await tx`update app.members set status = 'active' where id = ${w.adult.id}`;
      expect((await inbox(tx, w.owner)).map((n) => n.title)).toEqual(["Carteirinha reativada", "Carteirinha suspensa"].sort());
      expect(await inbox(tx, w.guardianA)).toHaveLength(0);
    }));

  it("a card cancelled is not a suspension notice", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await tx`update app.members set status = 'cancelled' where id = ${w.adult.id}`;
      expect(await inbox(tx, w.owner)).toHaveLength(0);
    }));
});

describe("a dependent's card follows the holder's (D18)", () => {
  async function approvedDependent(tx: Tx, w: World) {
    const staff: ScopedStaff = { accountId: w.admin, requestIp: null, schoolId: w.school };
    const holder: ScopedHolder = { accountId: w.owner, requestIp: null, memberId: w.adult.id, schoolId: w.school };
    const draft: DependentDraft = { fullName: "Ana Souza", cpf: "52998224725" as Cpf, birthDate: "2014-03-10", relationship: "filho", relationshipNote: null, email: null, adult: false };
    const out = await asSystem(tx, holder.accountId, (sp) => requestDependentSql(executorFor(sp), holder, draft, { digest: hex64(), sealed: `v1:k1:${randomUUID()}` }));
    if (out.kind !== "created") throw new Error(out.kind);
    await asSystem(tx, staff.accountId, (sp) => approveDependentSql(executorFor(sp), staff, out.memberId, null));
    await tx`delete from app.notifications`;
    return out.memberId;
  }

  it("suspended with the holder's card says so", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const dependent = await approvedDependent(tx, w);
      await tx`update app.members set status = 'suspended' where id = ${w.adult.id}`;
      expect((await tx`select status::text from app.members where id = ${dependent}`)[0]?.status).toBe("suspended");
      const [n] = (await inbox(tx, w.owner)).filter((x) => x.title.endsWith("Carteirinha suspensa") && x.title.startsWith("Carteirinha de Ana"));
      expect(n?.body).toContain("junto com a carteirinha do titular");
    }));

  it("suspended on its own keeps the plain copy", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const dependent = await approvedDependent(tx, w);
      await tx`update app.members set status = 'suspended' where id = ${dependent}`;
      const [n] = (await inbox(tx, w.owner)).filter((x) => x.title.startsWith("Carteirinha de Ana"));
      expect(n?.body).not.toContain("titular");
    }));
});

describe("the automatic notices are written in the decision's transaction", () => {
  it("photo approved and refused (with the reason), for the owner and the guardians", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const [approved] = await tx<{ id: string }[]>`insert into app.member_photos (member_id, school_id, storage_path) values (${w.adult.id}, ${w.school}, ${`${w.adult.id}/${randomUUID()}.webp`}) returning id`;
      // Every new photo is born a draft (member_photos_new_draft): the holder submits it, then the decision runs raw.
      await asUser(tx, w.owner, (sp) => sp`update app.member_photos set status = 'pending' where id = ${approved!.id}`);
      await tx`update app.member_photos set status = 'approved' where id = ${approved!.id}`;
      expect((await inbox(tx, w.owner)).map((n) => n.kind)).toEqual(["photo_approved"]);

      const [refused] = await tx<{ id: string }[]>`insert into app.member_photos (member_id, school_id, storage_path) values (${w.minor.id}, ${w.school}, ${`${w.minor.id}/${randomUUID()}.webp`}) returning id`;
      await asUser(tx, w.guardianA, (sp) => sp`update app.member_photos set status = 'pending' where id = ${refused!.id}`); // as the guardian
      await tx`update app.member_photos set status = 'rejected', rejection_reason = 'oculos_escuros' where id = ${refused!.id}`;
      for (const g of [w.guardianA, w.guardianB]) {
        const [n] = await inbox(tx, g);
        expect(n?.kind).toBe("photo_rejected");
        expect(n?.body).toContain("Óculos escuros");
        expect(n?.deep_link).toBe("/carteirinha/foto");
      }
    }));

  it("the school's own session decides a photo and the notice is still written; the session cannot edit notifications", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const [photo] = await tx<{ id: string }[]>`insert into app.member_photos (member_id, school_id, storage_path) values (${w.adult.id}, ${w.school}, ${`${w.adult.id}/${randomUUID()}.webp`}) returning id`;
      await asUser(tx, w.owner, (sp) => sp`update app.member_photos set status = 'pending' where id = ${photo!.id}`);
      await asUser(tx, w.staff, (sp) => sp`update app.member_photos set status = 'approved' where id = ${photo!.id}`);
      expect((await inbox(tx, w.owner)).map((n) => n.kind)).toEqual(["photo_approved"]);
      await expectPgError(asUser(tx, w.owner, (sp) => sp`update app.notifications set title = 'Falso' where account_id = ${w.owner}`), PERMISSION_DENIED);
    }));

  it("correction request approved or refused", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const ask = async () => {
        const [r] = await tx<{ id: string }[]>`insert into app.change_requests (school_id, member_id, requester_account_id, field, requested_value_ciphertext)
          values (${w.school}, ${w.adult.id}, ${w.owner}, 'full_name', ${`v1:k1:${randomUUID()}`}) returning id`;
        return r!.id;
      };
      await tx`update app.change_requests set status = 'approved' where id = ${await ask()}`;
      await tx`update app.change_requests set status = 'rejected', reason = 'Documento ilegível' where id = ${await ask()}`;
      const titles = (await inbox(tx, w.owner)).map((n) => n.title).sort();
      expect(titles).toEqual(["Correção aprovada", "Correção recusada"]);
      expect((await inbox(tx, w.owner)).find((n) => n.title === "Correção recusada")?.body).toContain("Documento ilegível");
    }));

  it("dependent approved or refused tells the holder, with the dependent's first name only", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const staff: ScopedStaff = { accountId: w.admin, requestIp: null, schoolId: w.school };
      const holder: ScopedHolder = { accountId: w.owner, requestIp: null, memberId: w.adult.id, schoolId: w.school };
      const draft = (cpf: string): DependentDraft => ({ fullName: "Ana Souza", cpf: cpf as Cpf, birthDate: "2014-03-10", relationship: "filho", relationshipNote: null, email: null, adult: false });
      const asked = async (cpf: string) => {
        const out = await asSystem(tx, holder.accountId, (sp) => requestDependentSql(executorFor(sp), holder, draft(cpf), { digest: hex64(), sealed: `v1:k1:${randomUUID()}` }));
        if (out.kind !== "created") throw new Error(out.kind);
        return out.memberId;
      };
      const first = await asked("52998224725");
      expect(await asSystem(tx, staff.accountId, (sp) => approveDependentSql(executorFor(sp), staff, first, null))).toBe("ok");
      const second = await asked("11144477735");
      expect(await asSystem(tx, staff.accountId, (sp) => rejectDependentSql(executorFor(sp), staff, second, "Documento ilegível"))).toBe("ok");
      const mine = await inbox(tx, w.owner);
      expect(mine.map((n) => n.kind).sort()).toEqual(["dependent_approved", "dependent_rejected"]);
      expect(mine.every((n) => n.body.includes("Ana") && !n.body.includes("Souza"))).toBe(true);
    }));
});

it("a deep link cannot point at another host", () =>
  withRollback(async (tx) => {
    const w = await world(tx);
    await expectPgError(tx.savepoint((sp) => sp`insert into app.notifications (account_id, kind, title, body, deep_link) values (${w.owner}, 'school_notice', 'Falso', 'Falso', '//evil.com')`), "23514");
    await tx`insert into app.notifications (account_id, kind, title, body, deep_link) values (${w.owner}, 'school_notice', 'Certo', 'Certo', '/carteirinha/foto')`;
  }));

const notice = (tx: Tx, accountId: string, school: string, audience: string, title = "Reunião de pais") =>
  asUser(tx, accountId, (sp) => sp<{ status: string; recipients: number }[]>`select status, recipients from app.send_school_notice(${school}::uuid, ${title}, 'Sábado às 9h.', ${audience}, false)`);

describe("school notice", () => {
  const preview = (tx: Tx, accountId: string, school: string, audience: string) =>
    asUser(tx, accountId, async (sp) => (await sp<{ n: number }[]>`select app.school_notice_audience(${school}::uuid, ${audience}) as n`)[0]!.n);

  it("audience: members with login, plus the guardians of minor students; employees only; no duplicates", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      expect(await preview(tx, w.admin, w.school, "students")).toBe(3); // the adult student + 2 guardians of the minor
      expect(await preview(tx, w.admin, w.school, "employees")).toBe(1);
      expect(await preview(tx, w.admin, w.school, "all")).toBe(4);
      await tx`update app.members set account_id = ${w.guardianA} where id = ${w.minor.id}`; // guardianA also holds a card: counted once
      expect(await preview(tx, w.admin, w.school, "all")).toBe(4);
    }));

  it("one insert for the audience, a sent record and an audit row without the text", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      expect(await notice(tx, w.admin, w.school, "all")).toEqual([{ status: "ok", recipients: 4 }]);
      expect(await inbox(tx, w.guardianB)).toMatchObject([{ kind: "school_notice", title: "Reunião de pais", deep_link: null }]);
      const [sent] = await asUser(tx, w.staff, (sp) => sp`select title, audience, recipient_count from app.school_notices`);
      expect(sent).toMatchObject({ title: "Reunião de pais", audience: "all", recipient_count: 4 });
      const [audit] = await tx<{ after: Record<string, unknown> }[]>`select after from app.audit_logs where action = 'school_notice.sent' and school_id = ${w.school}`;
      expect(audit?.after).toMatchObject({ audience: "all", recipients: 4 });
      expect(JSON.stringify(audit?.after)).not.toContain("Sábado");
    }));

  it("at most 3 per school in 7 days; another school is not affected; a notice for nobody is not sent", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      for (let i = 0; i < 3; i++) expect((await notice(tx, w.admin, w.school, "employees", `Aviso ${i}`))[0]?.status).toBe("ok");
      expect(await notice(tx, w.admin, w.school, "employees", "Aviso 4")).toEqual([{ status: "cap", recipients: 0 }]);
      expect(await notice(tx, w.outsider, w.elsewhere, "all")).toEqual([{ status: "empty", recipients: 0 }]);
      await tx`update app.school_notices set created_at = now() - interval '8 days' where title = 'Aviso 0'`;
      expect((await notice(tx, w.admin, w.school, "employees", "Aviso 5"))[0]?.status).toBe("ok");
    }));

  it("only the school_admin of THAT school sends; the secretaria and other schools are refused", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await expectPgError(notice(tx, w.staff, w.school, "all"), PERMISSION_DENIED);
      await expectPgError(notice(tx, w.outsider, w.school, "all"), PERMISSION_DENIED);
      await expectPgError(preview(tx, w.staff, w.school, "all"), PERMISSION_DENIED);
      // The network admin and the super admin are not the school's coordination either.
      const networkId = await createNetwork(tx);
      await tx`update app.schools set network_id = ${networkId} where id = ${w.school}`;
      await assignRole(tx, w.other, "network_admin", { networkId });
      await expectPgError(notice(tx, w.other, w.school, "all"), PERMISSION_DENIED);
      await assignRole(tx, w.guardianA, "super_admin");
      await expectPgError(notice(tx, w.guardianA, w.school, "all"), PERMISSION_DENIED);
      await expectPgError(asUser(tx, w.admin, (sp) => sp`select * from app.send_school_notice(null::uuid, 'Titulo', 'Texto', 'all', false)`), PERMISSION_DENIED);
      await expectPgError(asUser(tx, w.admin, (sp) => sp`select * from app.send_school_notice(${w.school}::uuid, null, 'Texto', 'all', false)`), "22023");
      await expectPgError(asUser(tx, w.admin, (sp) => sp`select * from app.send_school_notice(${w.school}::uuid, 'Titulo', null, 'all', false)`), "22023");
      await expectPgError(asUser(tx, w.admin, (sp) => sp`insert into app.notifications (account_id, kind, title, body) values (${w.owner}, 'school_notice', 'Falso', 'Falso')`), PERMISSION_DENIED);
    }));
});

describe("the inbox belongs to the account", () => {
  async function seeded(tx: Tx): Promise<World> {
    const w = await world(tx);
    await tx`update app.members set status = 'suspended' where id = ${w.adult.id}`;
    await tx`update app.members set status = 'suspended' where id = ${w.employee.id}`;
    return w;
  }

  it("a member reads only their own notifications and marks only their own as read", () =>
    withRollback(async (tx) => {
      const w = await seeded(tx);
      expect(await asUser(tx, w.owner, (sp) => sp`select id from app.notifications`)).toHaveLength(1);
      expect(await asUser(tx, w.other, (sp) => sp`select id from app.notifications where account_id = ${w.owner}`)).toHaveLength(0);
      const [theirs] = await tx<{ id: string }[]>`select id from app.notifications where account_id = ${w.owner}`;
      const [marked] = await asUser(tx, w.other, (sp) => sp`select app.mark_notifications_read(array[${theirs!.id}]::uuid[]) as n`);
      expect(marked?.n).toBe(0);
      expect(await tx`select 1 from app.notifications where id = ${theirs!.id} and read_at is null`).toHaveLength(1);
      const [mine] = await asUser(tx, w.owner, (sp) => sp`select app.mark_notifications_read(array[${theirs!.id}]::uuid[]) as n`);
      expect(mine?.n).toBe(1);
    }));
});

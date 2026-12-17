import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testUserIds } from "../support/auth-users";
import { asUser, attempt, CHECK_VIOLATION, expectPgError, PERMISSION_DENIED, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createBenefit, createMember, createPartner, createPartnership, createSchool, createStaff } from "../support/fixtures";

/**
 * D150 — Web Push. The offer push is queued by a BEFORE trigger on app.benefits in the offer's own statement; the weekly cap is
 * global per account; the automatic types come from one SQL function run daily; devices are written by two definer functions.
 */

let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(async () => {
  await sql.end({ timeout: 2 });
});

const FCM = "https://fcm.googleapis.com/fcm/send/";
const P256DH = "B" + "x".repeat(86);
const AUTH = "y".repeat(22);

async function world(tx: Tx) {
  const [student1, student2, employee, optedOut, admin, outsider] = users as [string, string, string, string, string, string];
  const school = await createSchool(tx);
  const elsewhere = await createSchool(tx);
  for (const id of [student1, student2, employee, optedOut, admin, outsider]) await createAccount(tx, id);
  await assignRole(tx, admin, "school_admin", { schoolId: school });
  await tx`update app.accounts set notification_prefs = jsonb_set(notification_prefs, '{promotions}', 'false') where id = ${optedOut}`;
  const m1 = await createMember(tx, school, { accountId: student1 });
  const m2 = await createMember(tx, school, { accountId: student2 });
  const m3 = await createMember(tx, school, { kind: "employee", accountId: employee });
  const m4 = await createMember(tx, school, { accountId: optedOut });
  await createMember(tx, elsewhere, { accountId: outsider });
  const partner = await createPartner(tx);
  const partnership = await createPartnership(tx, school, partner);
  return { student1, student2, employee, optedOut, admin, outsider, school, elsewhere, m1, m2, m3, m4, partner, partnership };
}
type World = Awaited<ReturnType<typeof world>>;

interface OfferOptions {
  type?: string;
  audience?: "todos" | "alunos" | "funcionarios";
  approval?: "approved" | "pending";
  notify?: boolean;
  winback?: number | null;
  partner?: string;
  partnership?: string;
  title?: string;
}

async function offer(tx: Tx, w: World, o: OfferOptions = {}) {
  const type = o.type ?? "relampago";
  const timed = type === "relampago" || type === "evento";
  const [b] = await tx<{ id: string }[]>`
    insert into app.benefits (partnership_id, school_id, partner_id, title, discount_type, discount_value, offer_type, audience, approval_status,
                              starts_at, ends_at, notify_members, winback_days, valid_weekdays, valid_from_time, valid_to_time, max_redemptions)
    values (${o.partnership ?? w.partnership}, ${w.school}, ${o.partner ?? w.partner}, ${o.title ?? "Combo 30%"}, 'percent', 30, ${type}, ${o.audience ?? "todos"}, ${o.approval ?? "approved"},
            ${timed ? tx`now()` : null}, ${timed ? tx`now() + interval '2 days'` : null}, ${o.notify ?? false}, ${o.winback ?? null},
            ${type === "horario_morto" ? tx`'{1,2,3}'::smallint[]` : tx`'{0,1,2,3,4,5,6}'::smallint[]`},
            ${type === "horario_morto" ? tx`'14:00'::time` : null}, ${type === "horario_morto" ? tx`'17:00'::time` : null}, ${type === "estoque_limitado" ? 50 : null})
    returning id`;
  return b!.id;
}

const pushes = (tx: Tx, accountId: string) =>
  tx<{ title: string; body: string; deep_link: string | null; is_push: boolean; sent_at: string | null; school_id: string }[]>`
    select title, body, deep_link, is_push, sent_at::text, school_id from app.notifications where account_id = ${accountId} and kind = 'offer_published' order by created_at`;

const countAll = async (tx: Tx, accounts: string[]) =>
  Object.fromEntries(await Promise.all(accounts.map(async (a) => [a, (await pushes(tx, a)).length] as const)));

/** Past pushes that count toward the weekly cap (any store, any kind). */
async function priorPushes(tx: Tx, w: World, accountId: string, n: number, daysAgo: number) {
  for (let i = 0; i < n; i += 1) {
    await tx`insert into app.notifications (account_id, school_id, kind, title, body, is_push, sent_at, created_at)
             values (${accountId}, ${w.school}, 'offer_published', 'Outra loja: oferta', 'Veja no catálogo.', true, now(), now() - make_interval(days => ${daysAgo}))`;
  }
}

describe("an offer going live queues the push in its own statement", () => {
  it("one is_push notice per eligible account, with the store and the offer in the title, a catalog link and no PII", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const id = await offer(tx, w, { title: "Combo 30%" });
      const [store] = await tx<{ trade_name: string }[]>`select trade_name from app.partners where id = ${w.partner}`;
      for (const account of [w.student1, w.student2, w.employee]) {
        const rows = await pushes(tx, account);
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ title: `${store!.trade_name}: Combo 30%`, is_push: true, sent_at: null, school_id: w.school });
        expect(rows[0]!.deep_link).toBe(`/carteirinha/beneficios?oferta=${id}`);
        expect(rows[0]!.body).not.toMatch(/\d{3}\.\d{3}|Aluno|Pessoa/);
      }
      expect(await countAll(tx, [w.optedOut, w.admin, w.outsider])).toEqual({ [w.optedOut]: 0, [w.admin]: 0, [w.outsider]: 0 });
      const [row] = await tx`select announced_at from app.benefits where id = ${id}`;
      expect(row!.announced_at).not.toBeNull();
    }));

  it("every push type announces, a permanent offer does not, and horario_morto only when the store asked to warn the members", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const count = async () => (await pushes(tx, w.student1)).length;
      await offer(tx, w, { type: "permanente" });
      expect(await count()).toBe(0);
      await offer(tx, w, { type: "horario_morto", notify: false });
      expect(await count()).toBe(0);
      const types = ["relampago", "evento", "estoque_limitado", "primeira_visita", "horario_morto"];
      // Seven promotions in one month: lift the school's monthly promotion cap (default 4) along with the push cap.
      await tx`update app.school_settings set weekly_push_cap = 7, monthly_promo_cap = 10 where school_id = ${w.school}`;
      let expected = 0;
      for (const type of types) {
        await offer(tx, w, { type, notify: type === "horario_morto" });
        expected += 1;
        expect(await count(), type).toBe(expected);
      }
    }));

  it("a pending offer is announced when the school approves it, once: later edits queue nothing", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const id = await offer(tx, w, { approval: "pending" });
      expect(await pushes(tx, w.student1)).toHaveLength(0);
      expect((await tx`select announced_at from app.benefits where id = ${id}`)[0]!.announced_at).toBeNull();
      await tx`update app.benefits set approval_status = 'approved' where id = ${id}`;
      expect(await pushes(tx, w.student1)).toHaveLength(1);
      await tx`update app.benefits set title = 'Combo 35%' where id = ${id}`;
      await tx`update app.benefits set status = 'paused' where id = ${id}`;
      await tx`update app.benefits set status = 'active' where id = ${id}`;
      expect(await pushes(tx, w.student1)).toHaveLength(1);
    }));

  it("an offer of a store or partnership that is not active yet stays unannounced", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const pendingPartner = await createPartner(tx, "pending");
      const pendingPartnership = await createPartnership(tx, w.school, pendingPartner);
      const id = await offer(tx, w, { partner: pendingPartner, partnership: pendingPartnership });
      expect(await pushes(tx, w.student1)).toHaveLength(0);
      expect((await tx`select announced_at from app.benefits where id = ${id}`)[0]!.announced_at).toBeNull();
    }));

  it("the audience fits: alunos reach students only, funcionarios employees only", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await offer(tx, w, { audience: "alunos" });
      expect(await countAll(tx, [w.student1, w.student2, w.employee])).toEqual({ [w.student1]: 1, [w.student2]: 1, [w.employee]: 0 });
      await tx`update app.school_settings set weekly_push_cap = 7 where school_id = ${w.school}`;
      await offer(tx, w, { audience: "funcionarios" });
      expect(await countAll(tx, [w.student1, w.student2, w.employee])).toEqual({ [w.student1]: 1, [w.student2]: 1, [w.employee]: 1 });
    }));

  it("a suspended card, a suspended account and a card from another school get nothing", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await tx`update app.members set status = 'suspended' where id = ${w.m1.id}`;
      await tx`update app.accounts set status = 'suspended' where id = ${w.student2}`;
      await offer(tx, w);
      expect(await countAll(tx, [w.student1, w.student2, w.employee, w.outsider])).toEqual({ [w.student1]: 0, [w.student2]: 0, [w.employee]: 1, [w.outsider]: 0 });
    }));
});

describe("the weekly cap is global per account (PRD 6.3)", () => {
  it("an account at the cap gets no row at all; below it, or with old pushes only, it does", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await priorPushes(tx, w, w.student1, 2, 1);
      await priorPushes(tx, w, w.student2, 1, 1);
      await priorPushes(tx, w, w.employee, 2, 8);
      await offer(tx, w);
      expect(await countAll(tx, [w.student1, w.student2, w.employee])).toEqual({ [w.student1]: 2, [w.student2]: 2, [w.employee]: 3 });
      const newest = await tx`select count(*)::int as n from app.notifications where account_id = ${w.student1} and created_at > now() - interval '1 minute'`;
      expect(newest[0]!.n).toBe(0);
    }));

  it("counts every store together: two offers of different stores fill the default cap of 2, a third gets nobody", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const other = await createPartner(tx);
      const otherPartnership = await createPartnership(tx, w.school, other);
      await offer(tx, w);
      await offer(tx, w, { partner: other, partnership: otherPartnership });
      expect((await pushes(tx, w.student1)).length).toBe(2);
      const third = await createPartner(tx);
      await offer(tx, w, { partner: third, partnership: await createPartnership(tx, w.school, third) });
      expect((await pushes(tx, w.student1)).length).toBe(2);
      const [row] = await tx`select count(*)::int as n from app.benefits where school_id = ${w.school} and announced_at is not null`;
      expect(row!.n).toBe(3); // the third still shows in the catalog and counts as announced
    }));

  it("cap 0 turns the offer push off; raising it lets the next offer through", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await tx`update app.school_settings set weekly_push_cap = 0 where school_id = ${w.school}`;
      await offer(tx, w);
      expect(await pushes(tx, w.student1)).toHaveLength(0);
      await tx`update app.school_settings set weekly_push_cap = 3 where school_id = ${w.school}`;
      await offer(tx, w);
      expect(await pushes(tx, w.student1)).toHaveLength(1);
    }));

  it("the coordination edits its own cap (0 to 7, audited by the app), but not the other commercial settings", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await asUser(tx, w.admin, (sp) => sp`update app.school_settings set weekly_push_cap = 4 where school_id = ${w.school}`);
      expect((await tx`select weekly_push_cap from app.school_settings where school_id = ${w.school}`)[0]!.weekly_push_cap).toBe(4);
      await expectPgError(attempt(tx, (sp) => asUser(sp, w.admin, (s) => s`update app.school_settings set monthly_promo_cap = 9 where school_id = ${w.school}`)), PERMISSION_DENIED);
      await expectPgError(attempt(tx, (sp) => asUser(sp, w.admin, (s) => s`update app.school_settings set weekly_push_cap = 8 where school_id = ${w.school}`)), CHECK_VIOLATION);
      const foreign = await asUser(tx, w.outsider, (sp) => sp`update app.school_settings set weekly_push_cap = 1 where school_id = ${w.school} returning school_id`);
      expect(foreign).toHaveLength(0);
      expect((await tx`select weekly_push_cap from app.school_settings where school_id = ${w.school}`)[0]!.weekly_push_cap).toBe(4);
    }));
});

describe("primeira_visita reaches only cards that never used the store", () => {
  it("an approved use at the store takes the card out; a use at another store or a cancelled one does not", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const staff = await createStaff(tx, w.partner);
      const other = await createPartner(tx);
      const otherStaff = await createStaff(tx, other);
      const benefits: Record<string, string> = {
        [w.partner]: await createBenefit(tx, w.partnership, w.school, w.partner),
        [other]: await createBenefit(tx, await createPartnership(tx, w.school, other), w.school, other),
      };
      const use = (partner: string, staffId: string, member: string, status: string) =>
        tx`insert into app.redemptions (school_id, partner_id, benefit_id, member_id, staff_id, method, status, photo_confirmed, cancelled_at, cancelled_by, cancel_reason)
           values (${w.school}, ${partner}, ${benefits[partner]!}, ${member}, ${staffId}, 'cpf', ${status}, true,
                   ${status === "cancelled" ? tx`now()` : null}, ${status === "cancelled" ? staffId : null}, ${status === "cancelled" ? "Lançado por engano" : null})`;
      await use(w.partner, staff, w.m1.id, "approved");
      await use(other, otherStaff, w.m2.id, "approved");
      await use(w.partner, staff, w.m3.id, "cancelled");
      await offer(tx, w, { type: "primeira_visita" });
      expect(await countAll(tx, [w.student1, w.student2, w.employee])).toEqual({ [w.student1]: 0, [w.student2]: 1, [w.employee]: 1 });
    }));
});

describe("the automatic types, run daily", () => {
  const run = (tx: Tx) => tx`select app_private.queue_automatic_offer_pushes() as n`;

  it("reconquista: members whose last approved use is winback_days to winback_days + 3 days old (the counter's rule, with catch-up); once per absence", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const staff = await createStaff(tx, w.partner);
      const benefit = await createBenefit(tx, w.partnership, w.school, w.partner);
      const use = (member: string, daysAgo: number) =>
        tx`insert into app.redemptions (created_at, school_id, partner_id, benefit_id, member_id, staff_id, method, status, photo_confirmed)
           values (now() - make_interval(days => ${daysAgo}), ${w.school}, ${w.partner}, ${benefit}, ${member}, ${staff}, 'cpf', 'approved', true)`;
      await use(w.m1.id, 30); // last use 30 days ago: the counter already accepts it
      await use(w.m2.id, 30);
      await use(w.m2.id, 3); // came back since: not away long enough
      await use(w.m3.id, 31); // a missed daily run: still reached
      await offer(tx, w, { type: "reconquista", winback: 30 });
      expect(await countAll(tx, [w.student1, w.student2, w.employee, w.optedOut])).toEqual({ [w.student1]: 0, [w.student2]: 0, [w.employee]: 0, [w.optedOut]: 0 });
      await run(tx);
      expect(await countAll(tx, [w.student1, w.student2, w.employee, w.optedOut])).toEqual({ [w.student1]: 1, [w.student2]: 0, [w.employee]: 1, [w.optedOut]: 0 });
      await run(tx);
      expect((await pushes(tx, w.student1)).length).toBe(1);
      expect((await pushes(tx, w.student1))[0]).toMatchObject({ is_push: true, sent_at: null });
    }));

  it("reconquista respects the weekly cap and the promotions preference", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const staff = await createStaff(tx, w.partner);
      const benefit = await createBenefit(tx, w.partnership, w.school, w.partner);
      for (const member of [w.m1.id, w.m4.id]) {
        await tx`insert into app.redemptions (created_at, school_id, partner_id, benefit_id, member_id, staff_id, method, status, photo_confirmed)
                 values (now() - interval '30 days', ${w.school}, ${w.partner}, ${benefit}, ${member}, ${staff}, 'cpf', 'approved', true)`;
      }
      await priorPushes(tx, w, w.student1, 2, 2);
      await offer(tx, w, { type: "reconquista", winback: 30 });
      await run(tx);
      expect(await countAll(tx, [w.student1, w.optedOut])).toEqual({ [w.student1]: 2, [w.optedOut]: 0 });
      expect((await tx`select count(*)::int as n from app.notifications where account_id = ${w.student1} and kind = 'offer_published' and created_at > now() - interval '1 minute'`)[0]!.n).toBe(0);
    }));

  it("aniversario: birth month members on the 1st of the month (school time zone); idempotent the same day", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const first = (await tx<{ first: boolean }[]>`select extract(day from (now() at time zone 'America/Sao_Paulo')) = 1 as first`)[0]!.first;
      await tx`update app.members set birth_date = (date_trunc('month', now() at time zone 'America/Sao_Paulo') + interval '9 days' - interval '15 years')::date where id = ${w.m1.id}`;
      await tx`update app.members set birth_date = (date_trunc('month', now() at time zone 'America/Sao_Paulo') + interval '40 days' - interval '15 years')::date where id = ${w.m2.id}`;
      await offer(tx, w, { type: "aniversario" });
      await run(tx);
      await run(tx);
      expect(await countAll(tx, [w.student1, w.student2])).toEqual({ [w.student1]: first ? 1 : 0, [w.student2]: 0 });
    }));
});

describe("devices (app.push_subscriptions)", () => {
  const save = (tx: Tx, account: string, endpoint: string, ua = "Mozilla/5.0") =>
    asUser(tx, account, (sp) => sp`select app.save_push_subscription(${endpoint}, ${P256DH}, ${AUTH}, ${ua})`);
  const rowsOf = (tx: Tx, endpoint: string) => tx<{ account_id: string; user_agent: string | null; failure_count: number }[]>`select account_id, user_agent, failure_count from app.push_subscriptions where endpoint = ${endpoint}`;

  it("saves for the caller; the same browser used by someone else moves to them", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const endpoint = `${FCM}${crypto.randomUUID()}`;
      await save(tx, w.student1, endpoint, "u".repeat(300));
      expect(await rowsOf(tx, endpoint)).toEqual([{ account_id: w.student1, user_agent: "u".repeat(200), failure_count: 0 }]);
      await save(tx, w.student2, endpoint);
      expect(await rowsOf(tx, endpoint)).toMatchObject([{ account_id: w.student2 }]);
    }));

  it("a session cannot read or write the table directly, and another account cannot remove someone's device", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const endpoint = `${FCM}${crypto.randomUUID()}`;
      await save(tx, w.student1, endpoint);
      await expectPgError(attempt(tx, (sp) => asUser(sp, w.student1, (s) => s`select * from app.push_subscriptions`)), PERMISSION_DENIED);
      await expectPgError(attempt(tx, (sp) => asUser(sp, w.student1, (s) => s`delete from app.push_subscriptions`)), PERMISSION_DENIED);
      const stranger = await asUser(tx, w.student2, (sp) => sp<{ removed: boolean }[]>`select app.remove_push_subscription(${endpoint}) as removed`);
      expect(stranger[0]!.removed).toBe(false);
      expect(await rowsOf(tx, endpoint)).toHaveLength(1);
      const owner = await asUser(tx, w.student1, (sp) => sp<{ removed: boolean }[]>`select app.remove_push_subscription(${endpoint}) as removed`);
      expect(owner[0]!.removed).toBe(true);
      expect(await rowsOf(tx, endpoint)).toHaveLength(0);
    }));

  it("a suspended account cannot save, a non-https endpoint or a bad key is refused by the table, and an account keeps at most 10 devices", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await tx`update app.accounts set status = 'suspended' where id = ${w.student2}`;
      await expectPgError(attempt(tx, () => save(tx, w.student2, `${FCM}${crypto.randomUUID()}`)), PERMISSION_DENIED);
      await expectPgError(attempt(tx, () => save(tx, w.student1, "http://fcm.googleapis.com/fcm/send/x")), CHECK_VIOLATION);
      await expectPgError(attempt(tx, (sp) => asUser(sp, w.student1, (s) => s`select app.save_push_subscription(${`${FCM}k`}, 'short', ${AUTH}, null)`)), CHECK_VIOLATION);
      for (let i = 0; i < 12; i += 1) await save(tx, w.student1, `${FCM}${crypto.randomUUID()}`);
      expect((await tx`select count(*)::int as n from app.push_subscriptions where account_id = ${w.student1}`)[0]!.n).toBe(10);
    }));

  it("erasing an account takes its devices away (ON DELETE CASCADE, D148)", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const endpoint = `${FCM}${crypto.randomUUID()}`;
      await save(tx, w.outsider, endpoint);
      await tx`delete from app.accounts where id = ${w.outsider}`;
      expect(await rowsOf(tx, endpoint)).toHaveLength(0);
    }));
});

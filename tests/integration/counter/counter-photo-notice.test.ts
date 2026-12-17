import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { notifyMissingPhotoSql } from "@/modules/counter/infrastructure/photo-notice-sql";
import { testUserIds } from "../support/auth-users";
import { asUser, expectPgError, PERMISSION_DENIED, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createMember } from "../support/fixtures";
import { card, counterWorld, executorFor, lookupCards } from "../support/counter";

/** D178 — why a card has no photo at the counter, and the one notice round per card per 7 days. Every test rolls back. */
afterAll(() => sql.end({ timeout: 2 }));

type PhotoStatus = "draft" | "pending" | "approved" | "rejected";
async function photo(tx: Tx, school: string, memberId: string, status: PhotoStatus, o: { current?: boolean; ageHours?: number } = {}) {
  await tx`set local session_replication_role = replica`;
  await tx`insert into app.member_photos (member_id, school_id, storage_path, status, is_current, rejection_reason, submitted_at, created_at)
    values (${memberId}, ${school}, ${`${memberId}/${randomUUID()}.webp`}, ${status}::app.photo_status, ${o.current ?? status !== "rejected"}, ${status === "rejected" ? "baixa_qualidade" : null}, case when ${status} <> 'draft' then now() end,
            now() - make_interval(hours => ${o.ageHours ?? 0}))`;
  await tx`set local session_replication_role = origin`;
}

const missing = async (tx: Tx, w: Awaited<ReturnType<typeof counterWorld>>, code: string) => (await lookupCards(tx, w, { code }))[0]!.missingPhoto;
const notify = (tx: Tx, memberId: string) => notifyMissingPhotoSql(executorFor(tx), memberId);

describe("missing_photo at the lookup", () => {
  it("says never_sent, pending, rejected or nothing, and a draft counts as never sent", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const none = await createMember(tx, w.school);
      const draft = await createMember(tx, w.school);
      await photo(tx, w.school, draft.id, "draft");
      const pending = await createMember(tx, w.school);
      await photo(tx, w.school, pending.id, "pending");
      const rejected = await createMember(tx, w.school);
      await photo(tx, w.school, rejected.id, "rejected");
      const approved = await card(tx, w.school);
      expect(await missing(tx, w, none.member_code)).toBe("never_sent");
      expect(await missing(tx, w, draft.member_code)).toBe("never_sent");
      expect(await missing(tx, w, pending.member_code)).toBe("pending");
      expect(await missing(tx, w, rejected.member_code)).toBe("rejected");
      expect(await missing(tx, w, approved.member_code)).toBeNull();
      expect(JSON.stringify(await lookupCards(tx, w, { code: rejected.member_code }))).not.toContain("baixa_qualidade");
    }));
});

describe("notifyMissingPhotoSql", () => {
  it("tells the person and the coordinators of THAT school only, once in 7 days, and again after", () =>
    withRollback(async (tx) => {
      const users = await testUserIds();
      const w = await counterWorld(tx);
      const other = await counterWorld(tx);
      for (const [u, school] of [[users[0]!, w.school], [users[1]!, w.school], [users[2]!, other.school]] as const) {
        await createAccount(tx, u);
        await assignRole(tx, u, "school_admin", { schoolId: school });
      }
      await createAccount(tx, users[3]!);
      const m = await createMember(tx, w.school, { accountId: users[3]! });
      await photo(tx, w.school, m.id, "rejected");

      expect(await notify(tx, m.id)).toBe(true);
      const mine = await tx`select kind::text as kind, member_id, deep_link, title, body from app.notifications where account_id = ${users[3]!}`;
      expect(mine).toMatchObject([{ kind: "photo_needed", member_id: m.id, deep_link: "/carteirinha/foto" }]);
      const staff = await tx`select account_id, member_id, deep_link, body from app.notifications where kind = 'counter_photo_refused' and school_id in (${w.school}, ${other.school}) order by account_id`;
      expect(staff.map((n) => n.account_id).sort()).toEqual([users[0]!, users[1]!].sort());
      expect(staff.every((n) => n.member_id === null && n.deep_link === `/instituicao/membros/${m.id}`)).toBe(true);
      expect(JSON.stringify(staff)).not.toContain("Aluno");

      expect(await notify(tx, m.id)).toBe(false);
      expect((await tx`select count(*)::int as n from app.notifications where kind in ('photo_needed', 'counter_photo_refused') and school_id in (${w.school}, ${other.school})`)[0]!.n).toBe(3);

      await tx`update app.counter_photo_notices set notified_at = now() - interval '8 days' where member_id = ${m.id}`;
      expect(await notify(tx, m.id)).toBe(true);
      expect((await tx`select count(*)::int as n from app.notifications where kind in ('photo_needed', 'counter_photo_refused') and school_id in (${w.school}, ${other.school})`)[0]!.n).toBe(6);
    }));

  it("a card without an account still tells the school", () =>
    withRollback(async (tx) => {
      const users = await testUserIds();
      const w = await counterWorld(tx);
      await createAccount(tx, users[0]!);
      await assignRole(tx, users[0]!, "school_admin", { schoolId: w.school });
      const m = await createMember(tx, w.school);
      expect(await notify(tx, m.id)).toBe(true);
      expect((await tx`select kind::text as kind from app.notifications where account_id = ${users[0]!}`).map((n) => n.kind)).toEqual(["counter_photo_refused"]);
    }));

  it("a dependent's notice opens the dependent's own page", () =>
    withRollback(async (tx) => {
      const users = await testUserIds();
      const w = await counterWorld(tx);
      await createAccount(tx, users[0]!);
      await assignRole(tx, users[0]!, "school_admin", { schoolId: w.school });
      const d = await createMember(tx, w.school, { kind: "dependent" });
      expect(await notify(tx, d.id)).toBe(true);
      expect((await tx`select deep_link from app.notifications where account_id = ${users[0]!}`)[0]!.deep_link).toBe(`/instituicao/dependentes/${d.id}`);
    }));

  it("sends nothing when the photo is approved or the card is suspended", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      expect(await notify(tx, (await card(tx, w.school)).id)).toBe(false);
      const suspended = await createMember(tx, w.school, { status: "suspended" });
      expect(await notify(tx, suspended.id)).toBe(false);
      expect((await tx`select count(*)::int as n from app.counter_photo_notices where member_id in (select id from app.members where school_id = ${w.school})`)[0]!.n).toBe(0);
    }));

  it("no session reads the claim table", () =>
    withRollback(async (tx) => {
      const users = await testUserIds();
      await expectPgError(asUser(tx, users[0]!, (sp) => sp`select * from app.counter_photo_notices`), PERMISSION_DENIED);
    }));
});

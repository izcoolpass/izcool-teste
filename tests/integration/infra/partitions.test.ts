import { afterAll, describe, expect, it } from "vitest";
import { expectPgError, RAISED, sql, withRollback, type Tx } from "../support/db";

/** D97 — yearly partitions for redemptions and audit_logs, and the 5-year purge. Every test rolls back. */
afterAll(() => sql.end({ timeout: 2 }));

const YEAR = new Date().getUTCFullYear();
const TODAY = `${YEAR}-06-15`;

async function partitions(tx: Tx, table: string): Promise<string[]> {
  const rows = await tx`select c.relname from pg_inherits i join pg_class c on c.oid = i.inhrelid
                         where i.inhparent = ${`app.${table}`}::regclass order by 1`;
  return rows.map((r) => r.relname as string);
}

/** Appends one row to the audit chain with an explicit timestamp, hashed exactly like write_audit. */
async function chainRow(tx: Tx, createdAt: string): Promise<{ seq: number; row_hash: string }> {
  const [row] = await tx<{ seq: number; row_hash: string }[]>`
    with prev as (select coalesce((select row_hash from app.audit_logs order by seq desc limit 1), repeat('0', 64)) as h),
    v as (select nextval('app.audit_logs_seq') as seq, ${createdAt}::timestamptz as ts, (select h from prev) as prev_hash)
    insert into app.audit_logs (created_at, seq, action, entity, prev_hash, row_hash)
    select v.ts, v.seq, 'test.chain', 'test', v.prev_hash,
           encode(extensions.digest(concat_ws('|', v.prev_hash, v.seq, extract(epoch from v.ts), null, null, null, 'test.chain', 'test', null, null, null, null), 'sha256'), 'hex')
      from v
    returning seq, row_hash`;
  return row!;
}

describe("yearly partitions (D97)", () => {
  it("both tables are split by year, with this year, next year and a default ready", () =>
    withRollback(async (tx) => {
      for (const table of ["redemptions", "audit_logs"]) {
        const names = await partitions(tx, table);
        expect(names.every((n) => new RegExp(`^${table}_(y\\d{4}|default)$`).test(n))).toBe(true);
        expect(names).toEqual(expect.arrayContaining([`${table}_default`, `${table}_y${YEAR}`, `${table}_y${YEAR + 1}`]));
      }
    }));

  it("the daily job is idempotent and reports what it purged", () =>
    withRollback(async (tx) => {
      const [{ m }] = (await tx`select app_private.daily_maintenance() as m`) as unknown as [{ m: Record<string, unknown> }];
      expect(m).toMatchObject({ redemption_years_dropped: [], audit_years_dropped: [] });
      const before = await partitions(tx, "redemptions");
      await tx`select app_private.daily_maintenance()`;
      expect(await partitions(tx, "redemptions")).toEqual(before);
    }));
});

describe("5-year retention (D97)", () => {
  it("drops a year only once it ended 5 years ago, never a recent one", () =>
    withRollback(async (tx) => {
      await tx`select app_private.ensure_yearly_partitions('redemptions', ${YEAR - 7}, ${YEAR - 5})`;
      const [{ dropped }] = (await tx`select app_private.purge_expired_partitions('redemptions', 5, ${TODAY}::date) as dropped`) as unknown as [{ dropped: number[] }];
      expect(dropped).toEqual([YEAR - 7, YEAR - 6]);
      const names = await partitions(tx, "redemptions");
      expect(names).toContain(`redemptions_y${YEAR - 5}`);
      expect(names).not.toContain(`redemptions_y${YEAR - 6}`);
    }));

  it("refuses a retention shorter than 5 years", () =>
    withRollback(async (tx) => {
      await expectPgError(tx.savepoint((sp) => sp`select app_private.purge_expired_partitions('audit_logs', 4)`), RAISED, /below 5 years/);
    }));

  it("keeps the audit chain verifiable after a purge, through an anchor", () =>
    withRollback(async (tx) => {
      await tx`delete from app.audit_logs`;
      await tx`delete from app_private.audit_chain_anchors`;
      await tx`select app_private.ensure_yearly_partitions('audit_logs', ${YEAR - 7}, ${YEAR - 7})`;
      const old = await chainRow(tx, `${YEAR - 7}-03-01T12:00:00Z`);
      const recent = await chainRow(tx, new Date().toISOString());
      expect((await tx`select app_private.verify_audit_chain() as broken`)[0]!.broken).toBeNull();

      const [{ dropped }] = (await tx`select app_private.purge_expired_partitions('audit_logs', 5, ${TODAY}::date) as dropped`) as unknown as [{ dropped: number[] }];
      expect(dropped).toEqual([YEAR - 7]);
      const anchors = await tx`select seq::int, row_hash from app_private.audit_chain_anchors`;
      expect(anchors).toEqual([{ seq: Number(old.seq), row_hash: old.row_hash }]);
      expect((await tx`select app_private.verify_audit_chain() as broken`)[0]!.broken).toBeNull();

      // Without the anchor the surviving row no longer links to the genesis hash: tampering shows.
      await tx`delete from app_private.audit_chain_anchors`;
      expect(Number((await tx`select app_private.verify_audit_chain() as broken`)[0]!.broken)).toBe(Number(recent.seq));
    }));
});

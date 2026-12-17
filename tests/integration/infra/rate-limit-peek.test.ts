import { randomBytes } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { sql, withRollback, type Tx } from "../support/db";

/** app.rate_limit_peek reads the same sliding window as app.rate_limit_hit without counting a hit (D104, wrong PINs only). */
afterAll(() => sql.end({ timeout: 2 }));

const key = () => randomBytes(16).toString("hex");
const hit = async (tx: Tx, k: string, limit: number) => (await tx`select allowed from app.rate_limit_hit('counter_pin.test', ${k}, ${limit}, 86400)`)[0]!.allowed as boolean;
const peek = async (tx: Tx, k: string, limit: number) => (await tx`select allowed, retry_after_seconds as wait from app.rate_limit_peek('counter_pin.test', ${k}, ${limit}, 86400)`)[0]! as { allowed: boolean; wait: number };
const hits = async (tx: Tx, k: string) => (await tx`select coalesce(sum(hits), 0)::int as n from app.rate_limit_hits where bucket = 'counter_pin.test' and key_digest = ${k}`)[0]!.n as number;

describe("rate_limit_peek", () => {
  it("never counts: any number of peeks leaves the hits as they were", () =>
    withRollback(async (tx) => {
      const k = key();
      for (let i = 0; i < 25; i += 1) expect((await peek(tx, k, 3)).allowed).toBe(true);
      expect(await hits(tx, k)).toBe(0);
      await hit(tx, k, 3);
      for (let i = 0; i < 25; i += 1) await peek(tx, k, 3);
      expect(await hits(tx, k)).toBe(1);
    }));

  it("is open while one more hit fits and closed once the limit is spent: ten wrong PINs lock the eleventh try", () =>
    withRollback(async (tx) => {
      const k = key();
      for (let i = 1; i <= 10; i += 1) {
        expect((await peek(tx, k, 10)).allowed, `before wrong PIN ${i}`).toBe(true);
        await hit(tx, k, 10);
      }
      const locked = await peek(tx, k, 10);
      expect(locked.allowed).toBe(false);
      expect(locked.wait).toBeGreaterThan(0);
    }));

  it("agrees with hit about the same key and buckets, and keys do not leak into each other", () =>
    withRollback(async (tx) => {
      const [a, b] = [key(), key()];
      await hit(tx, a, 2);
      await hit(tx, a, 2);
      expect((await peek(tx, a, 2)).allowed).toBe(false);
      expect((await peek(tx, b, 2)).allowed).toBe(true);
    }));

  it("sessions cannot execute it", async () => {
    const [row] = await sql`select has_function_privilege('authenticated', 'app.rate_limit_peek(text, text, int, int)', 'execute') as authd, has_function_privilege('anon', 'app.rate_limit_peek(text, text, int, int)', 'execute') as anon`;
    expect(row).toEqual({ authd: false, anon: false });
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { anyJobLate, DAILY_JOBS, jobState, type JobRow } from "@/modules/security/domain/jobs";

const now = new Date("2026-12-16T12:00:00Z");
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
const row = (over: Partial<JobRow> = {}): JobRow => ({ job: "push", trackedSince: hoursAgo(500), lastRunAt: hoursAgo(3), lastOkAt: hoursAgo(3), lastError: null, ...over });

describe("daily jobs (D173)", () => {
  it("lists exactly the jobs Vercel schedules", () => {
    const crons = (JSON.parse(readFileSync("vercel.json", "utf8")) as { crons: { path: string }[] }).crons;
    expect(DAILY_JOBS.map((j) => `/api/cron/${j.job}`).sort()).toEqual(crons.map((c) => c.path).sort());
  });

  it("tells on time, failed, late and not yet run apart", () => {
    expect(jobState(row(), now)).toBe("ok");
    expect(jobState(row({ lastOkAt: hoursAgo(25.9) }), now)).toBe("ok");
    expect(jobState(row({ lastOkAt: hoursAgo(26.1) }), now)).toBe("late");
    expect(jobState(row({ lastOkAt: hoursAgo(25), lastError: "boom" }), now)).toBe("failed");
    expect(jobState(row({ lastOkAt: hoursAgo(27), lastError: "boom" }), now)).toBe("late");
    expect(jobState(row({ lastRunAt: null, lastOkAt: null, trackedSince: hoursAgo(1) }), now)).toBe("waiting");
    expect(jobState(row({ lastRunAt: null, lastOkAt: null, trackedSince: hoursAgo(30) }), now)).toBe("late");
    expect(jobState(undefined, now)).toBe("late");
  });

  it("warns the monitor when one job is late or missing", () => {
    const all = DAILY_JOBS.map(({ job }) => row({ job }));
    expect(anyJobLate(all, now)).toBe(false);
    expect(anyJobLate(all.slice(1), now)).toBe(true);
    expect(anyJobLate([...all.slice(1), row({ job: all[0]!.job, lastOkAt: hoursAgo(48) })], now)).toBe(true);
  });
});

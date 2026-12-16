import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  after: vi.fn((work: () => unknown) => {
    void work();
  }),
  runOutbox: vi.fn(async (_handlers: Record<string, unknown>, _options: Record<string, unknown>) => ({ sent: 0, retried: 0, failed: 0 })),
  deliverNotice: vi.fn(),
  execute: vi.fn(),
  env: { ALERT_EMAIL_TO: ["ops@example.com"] as string[] | undefined },
  log: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

vi.mock("@/shared/infrastructure/privileged-metrics", () => ({ metricCounter: { count: vi.fn() } }));
vi.mock("next/server", () => ({ after: mocks.after }));
vi.mock("@/shared/infrastructure/privileged-outbox-worker", () => ({ runOutbox: mocks.runOutbox }));
vi.mock("@/shared/infrastructure/email/resend-sender", () => ({ deliverNotice: mocks.deliverNotice }));
vi.mock("@/shared/infrastructure/env", () => ({ serverEnv: () => mocks.env, isDemoMode: () => false }));
vi.mock("@/shared/infrastructure/logger", () => ({ log: mocks.log }));
vi.mock("@/shared/infrastructure/db/privileged", () => ({
  withSystemTransaction: async (_context: unknown, work: (tx: { execute: typeof mocks.execute }) => unknown) => work({ execute: mocks.execute }),
}));

const { dbSecurityEvents, deliverNoticeRow } = await import("@/modules/security/infrastructure/privileged-security-events");

/** The three statements of one `record`: log the event, read its counter, and (alerts only) enqueue the notice. */
function statements(occurrences: number, queued: boolean) {
  mocks.execute
    .mockResolvedValueOnce([{ id: "11111111-1111-4111-8111-111111111111" }])
    .mockResolvedValueOnce([{ occurrences }])
    .mockResolvedValueOnce(queued ? [{ id: 9 }] : []);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.env.ALERT_EMAIL_TO = ["ops@example.com"];
});

describe("alert delivery kick (D118)", () => {
  it("kicks delivery after a critical alert is queued: notices only, newest first", async () => {
    statements(1, true);
    await dbSecurityEvents.record({ kind: "support.email_desync", severity: "critical" });
    expect(mocks.after).toHaveBeenCalledOnce();
    expect(mocks.runOutbox).toHaveBeenCalledOnce();
    const [handlers, options] = mocks.runOutbox.mock.calls[0]!;
    expect(Object.keys(handlers)).toEqual(["email.notice"]);
    expect(options).toEqual({ limit: 5, topics: ["email.notice"], newestFirst: true });
  });

  it("does not kick when the dedupe key swallowed the row (one alert per kind per hour)", async () => {
    statements(1, false);
    await dbSecurityEvents.record({ kind: "support.email_desync", severity: "critical" });
    expect(mocks.after).not.toHaveBeenCalled();
  });

  it("queues nothing and kicks nothing for a warning, or without recipients", async () => {
    mocks.execute.mockResolvedValueOnce([{ id: "e1" }]).mockResolvedValueOnce([{ occurrences: 1 }]);
    await dbSecurityEvents.record({ kind: "auth.login_failed", severity: "warning" });
    mocks.env.ALERT_EMAIL_TO = undefined;
    mocks.execute.mockResolvedValueOnce([{ id: "e2" }]).mockResolvedValueOnce([{ occurrences: 1 }]);
    await dbSecurityEvents.record({ kind: "app.error", severity: "critical" });
    expect(mocks.execute).toHaveBeenCalledTimes(4);
    expect(mocks.after).not.toHaveBeenCalled();
  });

  it("outside a request scope `after` throws: the event is still recorded and nothing is thrown", async () => {
    mocks.after.mockImplementationOnce(() => {
      throw new Error("outside a request scope");
    });
    statements(1, true);
    await expect(dbSecurityEvents.record({ kind: "app.error", severity: "critical" })).resolves.toBeUndefined();
    expect(mocks.runOutbox).not.toHaveBeenCalled();
  });

  it("a failing kick is logged and never breaks the request", async () => {
    mocks.runOutbox.mockRejectedValueOnce(new Error("db down"));
    statements(1, true);
    await expect(dbSecurityEvents.record({ kind: "app.error", severity: "critical" })).resolves.toBeUndefined();
    await Promise.resolve();
    expect(mocks.log.error).toHaveBeenCalledWith("alert delivery kick failed", {}, expect.any(Error));
  });
});

describe("deliverNoticeRow", () => {
  const row = { id: 77, attempts: 1, accountStatus: null, accountEmail: null };

  it("passes the outbox id to the sender (idempotency) and returns its outcome", async () => {
    mocks.deliverNotice.mockResolvedValueOnce({ kind: "sent" });
    expect(await deliverNoticeRow({ kind: "alert" }, row)).toEqual({ kind: "sent" });
    expect(mocks.deliverNotice).toHaveBeenCalledWith({ kind: "alert" }, 77);
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it("a missing RESEND_API_KEY also records a warning event email.not_configured", async () => {
    const failed = { kind: "failed", error: "Envio de avisos não configurado (RESEND_API_KEY).", code: "not_configured" };
    mocks.deliverNotice.mockResolvedValueOnce(failed);
    mocks.execute.mockResolvedValueOnce([{ id: "e3" }]).mockResolvedValueOnce([{ occurrences: 1 }]);
    expect(await deliverNoticeRow({ kind: "alert" }, row)).toEqual(failed);
    expect(mocks.execute).toHaveBeenCalledTimes(2);
    expect(mocks.after).not.toHaveBeenCalled(); // a warning raises no alert, so no loop
  });

  it("other failures and retries record no such event", async () => {
    mocks.deliverNotice.mockResolvedValueOnce({ kind: "failed", error: "HTTP 422" }).mockResolvedValueOnce({ kind: "retry", error: "429" });
    await deliverNoticeRow({ kind: "alert" }, row);
    await deliverNoticeRow({ kind: "alert" }, row);
    expect(mocks.execute).not.toHaveBeenCalled();
  });
});

import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { previewPlatformNotice, savePlatformPushSettings, saveSchoolPushCap, sendPlatformNotice } from "@/modules/notifications/application/platform";
import type { PlatformNoticeDeps } from "@/modules/notifications/application/platform-ports";
import { deliverPendingPush, recordPushSignal } from "@/modules/notifications/application/push";
import type { DuePush, PushSignalDeps } from "@/modules/notifications/application/push-ports";
import { sendSchoolNotice } from "@/modules/notifications/application/notifications";
import { platformAudience, platformNoticeInput } from "@/modules/notifications/domain/platform";
import { noticeInput } from "@/modules/notifications/domain/notification";
import { pushPayload, tallyBySend } from "@/modules/notifications/domain/push";
import { signSendId, verifySendSignature } from "@/modules/notifications/infrastructure/push-signal";
import type { RateCheck } from "@/modules/security";

const SID = "22222222-2222-4222-8222-222222222222";
const SCHOOL = "33333333-3333-4333-8333-333333333333";
const ADMIN = { accountId: "11111111-1111-4111-8111-111111111111" };
const SECRET = "x".repeat(43);
const limiter = (allowed = true) => ({ hit: vi.fn(async (_c: readonly RateCheck[]) => ({ allowed, retryAfterSeconds: 60 })) });
const code = (r: { success: boolean; error?: { code: string } }) => (r.success ? "ok" : r.error?.code);

describe("push signature", () => {
  it("is 16 bytes of base64url and verifies for the same id and key", () => {
    const sig = signSendId(SID, SECRET);
    expect(sig).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(verifySendSignature(SID, sig, SECRET)).toBe(true);
  });

  it("refuses another id, another key, a changed, truncated or empty signature", () => {
    const sig = signSendId(SID, SECRET);
    expect(verifySendSignature("44444444-4444-4444-8444-444444444444", sig, SECRET)).toBe(false);
    expect(verifySendSignature(SID, sig, "y".repeat(43))).toBe(false);
    expect(verifySendSignature(SID, `${sig.slice(0, 21)}${sig.endsWith("A") ? "B" : "A"}`, SECRET)).toBe(false);
    expect(verifySendSignature(SID, sig.slice(0, 20), SECRET)).toBe(false);
    expect(verifySendSignature(SID, "", SECRET)).toBe(false);
  });
});

describe("payload, tally and delivery", () => {
  it("adds sid and sig only when the notice belongs to a send", () => {
    expect(JSON.parse(pushPayload({ title: "t", body: "b", deepLink: null, signal: { sid: SID, sig: "s".repeat(22) } }))).toEqual({ title: "t", body: "b", url: "/avisos", sid: SID, sig: "s".repeat(22) });
    expect(JSON.parse(pushPayload({ title: "t", body: "b", deepLink: null }))).not.toHaveProperty("sid");
  });

  it("aggregates devices targeted and each outcome per send, skipping rows without a send", () => {
    expect(tallyBySend([
      { sendId: SID, outcome: "sent" }, { sendId: SID, outcome: "failed" }, { sendId: SID, outcome: "gone" }, { sendId: SCHOOL, outcome: "sent" }, { sendId: null, outcome: "sent" },
    ])).toEqual([
      { sendId: SID, targeted: 3, delivered: 1, failed: 1, removed: 1 },
      { sendId: SCHOOL, targeted: 1, delivered: 1, failed: 0, removed: 0 },
    ]);
  });

  it("signs the payload per send and records the tallies with the device report", async () => {
    const device = { id: "d1", endpoint: "https://fcm.googleapis.com/fcm/send/d1", p256dh: "p", auth: "a" };
    const due: DuePush[] = [{ notificationId: "n1", title: "T", body: "B", deepLink: null, sendId: SID, devices: [device] }];
    const store = { claimDue: vi.fn(async () => due), record: vi.fn(async () => undefined), queueAutomatic: vi.fn(async () => 0) };
    const sender = { send: vi.fn(async (_d: unknown, _p: string) => "sent" as const) };
    await deliverPendingPush({ store, sender, sign: (id) => `sig-of-${id}` }, 10);
    expect(JSON.parse(sender.send.mock.calls[0]![1])).toMatchObject({ sid: SID, sig: `sig-of-${SID}` });
    expect(store.record).toHaveBeenCalledWith({ succeeded: ["d1"], failed: [], gone: [] }, [{ sendId: SID, targeted: 1, delivered: 1, failed: 0, removed: 0 }]);
  });
});

describe("recordPushSignal", () => {
  const deps = (verify: boolean, allowed = true) =>
    ({ store: { record: vi.fn(async () => undefined) }, limiter: limiter(allowed), verify: vi.fn(() => verify) }) satisfies PushSignalDeps;
  const body = { sid: SID, sig: "s".repeat(22), signal: "clicked" };

  it("counts a signed signal", async () => {
    const d = deps(true);
    expect(code(await recordPushSignal(d, body, "1.2.3.4"))).toBe("ok");
    expect(d.store.record).toHaveBeenCalledWith(SID, "clicked");
  });

  it("answers the same for a bad signature and counts nothing", async () => {
    const d = deps(false);
    expect(await recordPushSignal(d, body, null)).toEqual({ success: true, data: { recorded: true } });
    expect(d.store.record).not.toHaveBeenCalled();
  });

  it("refuses a malformed body and a limited IP", async () => {
    const d = deps(true);
    for (const raw of [null, {}, { ...body, sid: "nope" }, { ...body, sig: "short" }, { ...body, signal: "other" }]) expect(code(await recordPushSignal(d, raw, null))).toBe("VALIDATION_FAILED");
    expect(code(await recordPushSignal(deps(true, false), body, null))).toBe("RATE_LIMITED");
    expect(d.store.record).not.toHaveBeenCalled();
  });
});

describe("platform notice DTOs", () => {
  it("normalises the audience: ids only where the scope reads them, roles ignored for one account", () => {
    expect(platformAudience.parse({ scope: "all", ids: [SID], roles: ["student", "student"] })).toEqual({ scope: "all", ids: [], roles: ["student"] });
    expect(platformAudience.parse({ scope: "account", ids: [SID], roles: ["student"] })).toEqual({ scope: "account", ids: [SID], roles: [] });
    expect(platformAudience.parse({ scope: "schools", ids: [SID, SID, SCHOOL] }).ids).toEqual([SID, SCHOOL]);
  });

  it("refuses a scope without destination, two accounts, an unknown role and a bad id", () => {
    for (const a of [{ scope: "schools" }, { scope: "account", ids: [SID, SCHOOL] }, { scope: "network", ids: [] }, { scope: "all", roles: ["super_admin"] }, { scope: "schools", ids: ["x"] }, { scope: "x" }]) {
      expect(platformAudience.safeParse(a).success, JSON.stringify(a)).toBe(false);
    }
  });

  it("checks type, text limits and the internal link", () => {
    const ok = { kind: "system", title: "Manutenção", body: "Hoje às 22h.", link: "", audience: { scope: "all" } };
    expect(platformNoticeInput.parse(ok).link).toBeNull();
    expect(platformNoticeInput.parse({ ...ok, link: "/carteirinha/beneficios" }).link).toBe("/carteirinha/beneficios");
    for (const bad of [{ kind: "x" }, { title: "a" }, { body: "y".repeat(501) }, { link: "https://evil.example" }, { link: "//evil.example" }]) {
      expect(platformNoticeInput.safeParse({ ...ok, ...bad }).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it("the school notice push checkbox defaults to false", () => {
    const base = { title: "Aviso", body: "Texto aqui", audience: "all" };
    expect([noticeInput.parse(base).push, noticeInput.parse({ ...base, push: "on" }).push, noticeInput.parse({ ...base, push: "" }).push]).toEqual([false, true, false]);
  });
});

describe("platform use cases", () => {
  const deps = (allowed = true) =>
    ({
      store: {
        audience: vi.fn(async () => ({ accounts: 3, devices: 2 })), send: vi.fn(async () => ({ status: "ok" as const, recipients: 3, pushQueued: 2 })),
        setPushSettings: vi.fn(async () => undefined), setSchoolPushCap: vi.fn(async () => undefined),
      },
      limiter: limiter(allowed),
    }) satisfies PlatformNoticeDeps;
  const raw = { kind: "notice", title: "Recado", body: "Texto do recado.", link: "", scope: "schools", ids: [SCHOOL], roles: ["student"] };

  it("previews and sends with the validated audience", async () => {
    const d = deps();
    expect(await previewPlatformNotice(d, ADMIN, raw)).toEqual({ success: true, data: { accounts: 3, devices: 2 } });
    expect(await sendPlatformNotice(d, ADMIN, raw)).toEqual({ success: true, data: { recipients: 3, pushQueued: 2 } });
    expect(d.store.send).toHaveBeenCalledWith(ADMIN, expect.objectContaining({ kind: "notice", link: null, audience: { scope: "schools", ids: [SCHOOL], roles: ["student"] } }));
  });

  it("an invalid notice never reaches the store or the limiter; a limited admin is stopped; empty is a typed error", async () => {
    const d = deps();
    expect(code(await sendPlatformNotice(d, ADMIN, { ...raw, title: "" }))).toBe("VALIDATION_FAILED");
    expect(code(await previewPlatformNotice(d, ADMIN, { ...raw, scope: "account", ids: [] }))).toBe("VALIDATION_FAILED");
    expect(d.limiter.hit).not.toHaveBeenCalled();
    const limited = deps(false);
    expect(code(await sendPlatformNotice(limited, ADMIN, raw))).toBe("RATE_LIMITED");
    expect(limited.store.send).not.toHaveBeenCalled();
    d.store.send.mockResolvedValueOnce({ status: "empty" } as never);
    expect(code(await sendPlatformNotice(d, ADMIN, raw))).toBe("PRECONDITION_FAILED");
  });

  it("saves the pause switches and caps, refusing out-of-range values", async () => {
    const d = deps();
    expect(code(await savePlatformPushSettings(d, ADMIN, { pausedAll: "on", pausedSources: ["offer", "offer", "winback"], maxWeeklyCap: "5" }))).toBe("ok");
    expect(d.store.setPushSettings).toHaveBeenCalledWith(ADMIN, { pausedAll: true, pausedSources: ["offer", "winback"], maxWeeklyCap: 5 });
    expect(code(await savePlatformPushSettings(d, ADMIN, { pausedSources: ["system"], maxWeeklyCap: "5" }))).toBe("VALIDATION_FAILED");
    expect(code(await savePlatformPushSettings(d, ADMIN, { maxWeeklyCap: "8" }))).toBe("VALIDATION_FAILED");
    expect(code(await savePlatformPushSettings(d, ADMIN, { maxWeeklyCap: "" }))).toBe("VALIDATION_FAILED");
    expect(code(await saveSchoolPushCap(d, ADMIN, { schoolId: SCHOOL, cap: "3", locked: "on" }))).toBe("ok");
    expect(d.store.setSchoolPushCap).toHaveBeenCalledWith(ADMIN, { schoolId: SCHOOL, cap: 3, locked: true });
    expect(code(await saveSchoolPushCap(d, ADMIN, { schoolId: "x", cap: "3" }))).toBe("VALIDATION_FAILED");
  });

  it("the school notice maps push_cap to a typed error and passes the push flag", async () => {
    const store = {
      markRead: vi.fn(), audienceCount: vi.fn(),
      send: vi.fn(async () => ({ status: "push_cap" as const })),
    };
    const actor = { ...ADMIN, schoolId: SCHOOL, canWrite: true };
    const result = await sendSchoolNotice({ store, limiter: limiter() }, actor, { title: "Aviso", body: "Texto aqui", audience: "all", push: "on" });
    expect(code(result)).toBe("PRECONDITION_FAILED");
    expect(store.send).toHaveBeenCalledWith(actor, SCHOOL, { title: "Aviso", body: "Texto aqui", audience: "all", push: true });
  });
});

describe("service worker signals", () => {
  function worker() {
    const handlers = new Map<string, (event: unknown) => void>();
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => new Response(null, { status: 204 }));
    const shown: unknown[] = [];
    const self = {
      location: { origin: "https://app.test" },
      addEventListener: (t: string, fn: (e: unknown) => void) => handlers.set(t, fn),
      registration: { showNotification: vi.fn(async (_t: string, o: unknown) => void shown.push(o)) },
      clients: { matchAll: vi.fn(async () => []), openWindow: vi.fn(async () => undefined), claim: vi.fn() },
    };
    runInNewContext(readFileSync("public/sw.js", "utf8"), { self, caches: {}, fetch, Request, Response, URL, Promise });
    return { handlers, fetch, self, shown };
  }
  const run = async (fn: (e: unknown) => void, event: Record<string, unknown>) => {
    const waits: Promise<unknown>[] = [];
    fn({ ...event, waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
  };

  it("reports displayed on push and clicked on click, without credentials, when sid and sig are strings", async () => {
    const w = worker();
    const data = { title: "T", body: "B", url: "/avisos", sid: SID, sig: "s".repeat(22) };
    await run(w.handlers.get("push")!, { data: { json: () => data } });
    expect(w.fetch).toHaveBeenCalledTimes(1);
    const [url, init] = w.fetch.mock.calls[0]!;
    expect(url).toBe("/api/push/signal");
    expect(init).toMatchObject({ method: "POST", credentials: "omit" });
    expect(JSON.parse(init!.body as string)).toEqual({ sid: SID, sig: data.sig, signal: "displayed" });
    await run(w.handlers.get("notificationclick")!, { notification: { close: vi.fn(), data: { url: "/avisos", sid: SID, sig: data.sig } } });
    expect(JSON.parse(w.fetch.mock.calls[1]![1]!.body as string).signal).toBe("clicked");
    expect(w.self.clients.openWindow).toHaveBeenCalledWith("https://app.test/avisos");
  });

  it("sends nothing without sid and sig, and never throws when the network fails", async () => {
    const w = worker();
    await run(w.handlers.get("push")!, { data: { json: () => ({ title: "T", url: "/x" }) } });
    expect(w.fetch).not.toHaveBeenCalled();
    w.fetch.mockRejectedValue(new TypeError("offline"));
    await run(w.handlers.get("push")!, { data: { json: () => ({ title: "T", sid: SID, sig: "s".repeat(22) }) } });
    await run(w.handlers.get("notificationclick")!, { notification: { close: vi.fn(), data: { sid: SID, sig: "s".repeat(22) } } });
    expect(w.self.clients.openWindow).toHaveBeenCalledWith("https://app.test/avisos");
  });
});

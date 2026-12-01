import { describe, expect, it, vi } from "vitest";
import { deliverPendingPush, queueAutomaticOfferPushes, removePushSubscription, savePushSubscription } from "@/modules/notifications/application/push";
import type { DuePush, PushDeliveryDeps, PushSender, PushSubscriptionDeps } from "@/modules/notifications/application/push-ports";
import { isPushServiceEndpoint, outcomeOfError, pushPayload, pushSubscriptionInput } from "@/modules/notifications/domain/push";
import { applicationServerKey, detectPushSupport, subscriptionFields, type PushEnvironment } from "@/modules/notifications/ui/push-support";
import type { RateCheck } from "@/modules/security";
import { parseServerEnv } from "@/shared/infrastructure/env/schema";

const P256DH = "B" + "x".repeat(86);
const AUTH = "y".repeat(22);
const FCM = "https://fcm.googleapis.com/fcm/send/abc123";
const VIEWER = { accountId: "11111111-1111-4111-8111-111111111111" };

describe("push subscription DTO", () => {
  const valid = { endpoint: FCM, p256dh: P256DH, auth: AUTH, userAgent: "  Mozilla/5.0  " };

  it("accepts a real push service and trims the user agent; a blank one is dropped", () => {
    expect(pushSubscriptionInput.parse(valid)).toEqual({ ...valid, userAgent: "Mozilla/5.0" });
    expect(pushSubscriptionInput.parse({ ...valid, userAgent: " " }).userAgent).toBeUndefined();
  });

  it("accepts the Mozilla, Apple and Windows push services", () => {
    for (const endpoint of ["https://updates.push.services.mozilla.com/wpush/v2/abc", "https://web.push.apple.com/abc", "https://wns2-par02p.notify.windows.com/w/?token=abc"]) {
      expect(isPushServiceEndpoint(endpoint)).toBe(true);
    }
  });

  it("refuses anything that is not https on a push service host (no request to an internal address)", () => {
    for (const endpoint of [
      "http://fcm.googleapis.com/fcm/send/abc", "https://169.254.169.254/latest", "https://localhost/x", "https://10.0.0.1/x", "https://evil.example/fcm.googleapis.com",
      "https://fcm.googleapis.com.evil.example/x", "https://user:pw@fcm.googleapis.com/x", "https://fcm.googleapis.com:8443/x", "javascript:alert(1)", "not a url", "",
    ]) {
      expect(isPushServiceEndpoint(endpoint), endpoint).toBe(false);
      expect(pushSubscriptionInput.safeParse({ ...valid, endpoint }).success, endpoint).toBe(false);
    }
  });

  it("refuses an endpoint over 1000 characters, short or non base64url keys and a long user agent", () => {
    const fields = (raw: object) => Object.keys(pushSubscriptionInput.safeParse(raw).error?.flatten().fieldErrors ?? {});
    expect(fields({ ...valid, endpoint: `${FCM}/${"a".repeat(1000)}` })).toEqual(["endpoint"]);
    expect(fields({ ...valid, p256dh: "short" })).toEqual(["p256dh"]);
    expect(fields({ ...valid, p256dh: "!".repeat(87) })).toEqual(["p256dh"]);
    expect(fields({ ...valid, auth: "a".repeat(40) })).toEqual(["auth"]);
    expect(fields({ ...valid, userAgent: "u".repeat(201) })).toEqual(["userAgent"]);
  });
});

describe("payload and delivery answers", () => {
  it("carries the title, a short body and an internal link; anything else falls back to the inbox", () => {
    expect(JSON.parse(pushPayload({ title: "Loja X: 30% off", body: "Oferta nova", deepLink: "/carteirinha/beneficios?oferta=abc" }))).toEqual({
      title: "Loja X: 30% off", body: "Oferta nova", url: "/carteirinha/beneficios?oferta=abc",
    });
    for (const deepLink of ["//evil.example", "https://evil.example", null]) {
      expect(JSON.parse(pushPayload({ title: "t", body: "b", deepLink })).url).toBe("/avisos");
    }
    expect(JSON.parse(pushPayload({ title: "t".repeat(300), body: "b".repeat(900), deepLink: null }))).toMatchObject({ title: "t".repeat(120), body: "b".repeat(200) });
  });

  it("404 and 410 mean gone; every other error is a failure", () => {
    expect([outcomeOfError({ statusCode: 404 }), outcomeOfError({ statusCode: 410 })]).toEqual(["gone", "gone"]);
    expect([outcomeOfError({ statusCode: 500 }), outcomeOfError({ statusCode: 429 }), outcomeOfError(new Error("timeout")), outcomeOfError(null)]).toEqual(["failed", "failed", "failed", "failed"]);
  });
});

describe("save and remove use cases", () => {
  const deps = (allowed = true) =>
    ({
      store: { save: vi.fn(async () => undefined), remove: vi.fn(async () => true) },
      limiter: { hit: vi.fn(async (_c: readonly RateCheck[]) => ({ allowed, retryAfterSeconds: 90 })) },
    }) satisfies PushSubscriptionDeps;
  const raw = { endpoint: FCM, p256dh: P256DH, auth: AUTH, userAgent: "" };
  const code = (r: { success: boolean; error?: { code: string } }) => (r.success ? "ok" : r.error?.code);

  it("saves for the signed-in account only, after validation and the limiter", async () => {
    const d = deps();
    expect(code(await savePushSubscription(d, VIEWER, raw))).toBe("ok");
    expect(d.store.save).toHaveBeenCalledWith(VIEWER, { endpoint: FCM, p256dh: P256DH, auth: AUTH, userAgent: undefined });
  });

  it("an invalid subscription never reaches the store or spends the limiter", async () => {
    const d = deps();
    expect(code(await savePushSubscription(d, VIEWER, { ...raw, endpoint: "https://169.254.169.254/x" }))).toBe("VALIDATION_FAILED");
    expect(d.store.save).not.toHaveBeenCalled();
    expect(d.limiter.hit).not.toHaveBeenCalled();
  });

  it("is rate limited per account", async () => {
    const d = deps(false);
    expect(code(await savePushSubscription(d, VIEWER, raw))).toBe("RATE_LIMITED");
    expect(code(await removePushSubscription(d, VIEWER, { endpoint: FCM }))).toBe("RATE_LIMITED");
    expect(d.store.save).not.toHaveBeenCalled();
    expect(d.store.remove).not.toHaveBeenCalled();
  });

  it("removes by endpoint and reports whether a row of the caller was there", async () => {
    const d = deps();
    d.store.remove.mockResolvedValueOnce(false);
    const result = await removePushSubscription(d, VIEWER, { endpoint: FCM });
    expect(result).toEqual({ success: true, data: { removed: false } });
    expect(d.store.remove).toHaveBeenCalledWith(VIEWER, FCM);
    expect(code(await removePushSubscription(d, VIEWER, { endpoint: "" }))).toBe("VALIDATION_FAILED");
  });
});

describe("deliverPendingPush", () => {
  const device = (id: string) => ({ id, endpoint: `https://fcm.googleapis.com/fcm/send/${id}`, p256dh: P256DH, auth: AUTH });
  const due = (id: string, devices: string[]): DuePush => ({ notificationId: id, title: "Loja: oferta", body: "Veja no catálogo.", deepLink: "/carteirinha/beneficios", sendId: null, devices: devices.map(device) });

  function run(queue: DuePush[], answer: (id: string) => "sent" | "gone" | "failed" | "throw") {
    const sender: PushSender = {
      send: vi.fn(async (d) => {
        const outcome = answer(d.id);
        if (outcome === "throw") throw new Error("socket hang up");
        return outcome;
      }),
    };
    const store = { claimDue: vi.fn(async () => queue), record: vi.fn(async () => undefined), queueAutomatic: vi.fn(async () => 7) };
    const deps: PushDeliveryDeps = { store, sender, sign: () => "s".repeat(22) };
    return { deps, sender, store };
  }

  it("without VAPID keys nothing is claimed or queued", async () => {
    const store = { claimDue: vi.fn(async () => []), record: vi.fn(async () => undefined), queueAutomatic: vi.fn(async () => 1) };
    expect(await deliverPendingPush({ store, sender: null, sign: () => "" }, 50)).toEqual({ skipped: "push_not_configured" });
    expect(await queueAutomaticOfferPushes({ store, sender: null, sign: () => "" })).toEqual({ skipped: "push_not_configured" });
    expect(store.claimDue).not.toHaveBeenCalled();
    expect(store.queueAutomatic).not.toHaveBeenCalled();
  });

  it("sends the payload to every device, records successes, failures and gone devices apart", async () => {
    const { deps, sender, store } = run([due("n1", ["ok", "dead"]), due("n2", ["flaky", "boom"])], (id) => (id === "ok" ? "sent" : id === "dead" ? "gone" : id === "flaky" ? "failed" : "throw"));
    expect(await deliverPendingPush(deps, 100)).toEqual({ claimed: 2, delivered: 1, failed: 2, removed: 1 });
    expect(sender.send).toHaveBeenCalledTimes(4);
    expect(JSON.parse((vi.mocked(sender.send).mock.calls[0]![1]))).toEqual({ title: "Loja: oferta", body: "Veja no catálogo.", url: "/carteirinha/beneficios" });
    expect(store.record).toHaveBeenCalledWith({ succeeded: ["ok"], failed: ["flaky", "boom"], gone: ["dead"] }, []);
  });

  it("a device in two notices counts once; a success beats a failure for the same device", async () => {
    let calls = 0;
    const { deps, store } = run([due("n1", ["phone"]), due("n2", ["phone"])], () => (calls++ === 0 ? "failed" : "sent"));
    expect(await deliverPendingPush(deps, 100)).toEqual({ claimed: 2, delivered: 1, failed: 0, removed: 0 });
    expect(store.record).toHaveBeenCalledWith({ succeeded: ["phone"], failed: [], gone: [] }, []);
  });

  it("notices of accounts with no device are claimed (so they are not retried) and record nothing", async () => {
    const { deps, store } = run([due("n1", [])], () => "sent");
    expect(await deliverPendingPush(deps, 100)).toEqual({ claimed: 1, delivered: 0, failed: 0, removed: 0 });
    expect(store.record).not.toHaveBeenCalled();
  });

  it("clamps the batch size handed to the claim", async () => {
    const { deps, store } = run([], () => "sent");
    await deliverPendingPush(deps, 0);
    await deliverPendingPush(deps, 100_000);
    expect(store.claimDue.mock.calls.map((c) => c.at(0))).toEqual([1, 500]);
  });

  it("queues the automatic offers through the SQL function", async () => {
    const { deps } = run([], () => "sent");
    expect(await queueAutomaticOfferPushes(deps)).toEqual({ queued: 7 });
  });
});

describe("browser support", () => {
  const base: PushEnvironment = {
    userAgent: "Mozilla/5.0 (Linux; Android 14)", platform: "Linux armv8l", maxTouchPoints: 5, standalone: false,
    hasServiceWorker: true, hasPushManager: true, hasNotification: true, permission: "default",
  };

  it("ready, denied and unsupported", () => {
    expect(detectPushSupport(base)).toBe("ready");
    expect(detectPushSupport({ ...base, permission: "denied" })).toBe("denied");
    expect(detectPushSupport({ ...base, hasPushManager: false })).toBe("unsupported");
    expect(detectPushSupport({ ...base, hasServiceWorker: false })).toBe("unsupported");
  });

  it("an iPhone or iPad that has not installed the app is told to install it, even though Safari hides the push API", () => {
    const iphone = { ...base, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", platform: "iPhone", hasPushManager: false };
    expect(detectPushSupport(iphone)).toBe("needs_install");
    expect(detectPushSupport({ ...iphone, userAgent: "Mozilla/5.0 (Macintosh)", platform: "MacIntel", maxTouchPoints: 5 })).toBe("needs_install");
    expect(detectPushSupport({ ...iphone, standalone: true, hasPushManager: true })).toBe("ready");
    expect(detectPushSupport({ ...base, userAgent: "Mozilla/5.0 (Macintosh)", platform: "MacIntel", maxTouchPoints: 0 })).toBe("ready");
  });

  it("converts the VAPID public key to bytes and builds the save fields", () => {
    const bytes = applicationServerKey("AQID-_8");
    expect([...bytes]).toEqual([1, 2, 3, 251, 255]);
    expect(subscriptionFields({ endpoint: FCM, keys: { p256dh: P256DH, auth: AUTH } }, "UA")).toEqual({ endpoint: FCM, p256dh: P256DH, auth: AUTH, userAgent: "UA" });
    expect(subscriptionFields({ endpoint: FCM, keys: { p256dh: P256DH } }, "UA")).toBeNull();
    expect(subscriptionFields({}, "UA")).toBeNull();
  });
});

describe("VAPID environment", () => {
  const key = Buffer.alloc(32, 7).toString("base64");
  const ring = JSON.stringify({ k1: key });
  const base = {
    APP_ENV: "local", NEXT_PUBLIC_SITE_URL: "http://localhost:3000", NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_xxxxxxxxxxxxxxxx", SUPABASE_SECRET_KEY: "sb_secret_xxxxxxxxxxxxxxxxxxxxxx",
    DATABASE_URL: "postgresql://postgres:postgres@127.0.0.1:54322/postgres", COOKIE_KEYS: ring, COOKIE_ACTIVE_KID: "k1", PII_KEYS: ring, PII_ACTIVE_KID: "k1", PII_HMAC_KEY: key,
  };
  const pub = "B" + "a".repeat(86);
  const priv = "c".repeat(43);

  it("is optional: none set means off, with the default subject", () => {
    const env = parseServerEnv({ ...base, VAPID_PUBLIC_KEY: "", VAPID_PRIVATE_KEY: " " });
    expect(env.VAPID_PUBLIC_KEY).toBeUndefined();
    expect(env.VAPID_PRIVATE_KEY).toBeUndefined();
    expect(env.VAPID_SUBJECT).toBe("mailto:contato@izcool.com.br");
  });

  it("both keys together are accepted; one alone, a malformed key or a bad subject is refused", () => {
    expect(parseServerEnv({ ...base, VAPID_PUBLIC_KEY: pub, VAPID_PRIVATE_KEY: priv, VAPID_SUBJECT: "https://izcool.com.br/contato" }).VAPID_PUBLIC_KEY).toBe(pub);
    expect(() => parseServerEnv({ ...base, VAPID_PUBLIC_KEY: pub })).toThrow(/VAPID_PRIVATE_KEY/);
    expect(() => parseServerEnv({ ...base, VAPID_PRIVATE_KEY: priv })).toThrow(/VAPID_PUBLIC_KEY/);
    expect(() => parseServerEnv({ ...base, VAPID_PUBLIC_KEY: "short", VAPID_PRIVATE_KEY: priv })).toThrow(/VAPID_PUBLIC_KEY/);
    expect(() => parseServerEnv({ ...base, VAPID_SUBJECT: "contato@izcool.com.br" })).toThrow(/VAPID_SUBJECT/);
  });
});

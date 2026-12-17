import { describe, expect, it, vi } from "vitest";
import { log } from "@/shared/infrastructure/logger";
import { parseServerEnv } from "@/shared/infrastructure/env/schema";

const key = Buffer.alloc(32, 7).toString("base64");
const ring = JSON.stringify({ k1: key });

const valid = {
  APP_ENV: "local",
  NEXT_PUBLIC_SITE_URL: "http://localhost:3000",
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_xxxxxxxxxxxxxxxx",
  SUPABASE_SECRET_KEY: "sb_secret_xxxxxxxxxxxxxxxxxxxxxx",
  DATABASE_URL: "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
  COOKIE_KEYS: ring,
  COOKIE_ACTIVE_KID: "k1",
  PII_KEYS: ring,
  PII_ACTIVE_KID: "k1",
  PII_HMAC_KEY: key,
};

const production = {
  ...valid,
  APP_ENV: "production",
  NEXT_PUBLIC_SITE_URL: "https://app.izcool.app",
  TRUSTED_IP_HEADER: "x-vercel-forwarded-for",
  CRON_SECRET: "c".repeat(40),
};

describe("parseServerEnv", () => {
  it("accepts a complete local configuration and applies defaults", () => {
    const env = parseServerEnv(valid);
    expect(env.MAINTENANCE_MODE).toBe("off");
    // D60: the scheduled retention purge is off unless switched on explicitly.
    expect(env.RETENTION_CRON_ENABLED).toBe("off");
    expect(parseServerEnv({ ...valid, RETENTION_CRON_ENABLED: "on" }).RETENTION_CRON_ENABLED).toBe("on");
    expect(() => parseServerEnv({ ...valid, RETENTION_CRON_ENABLED: "yes" })).toThrow(/RETENTION_CRON_ENABLED/);
    expect(env.DEFAULT_TIME_ZONE).toBe("America/Sao_Paulo");
    expect(env.COOKIE_KEYS.k1).toBe(key);
  });

  it("accepts a complete production configuration", () => {
    expect(() => parseServerEnv(production)).not.toThrow();
  });

  it("rejects keys that are not 32 bytes", () => {
    expect(() => parseServerEnv({ ...valid, COOKIE_KEYS: JSON.stringify({ k1: "c2hvcnQ=" }) })).toThrow(/COOKIE_KEYS/);
  });

  it("rejects an active kid that is not in the keyring", () => {
    expect(() => parseServerEnv({ ...valid, PII_ACTIVE_KID: "nope" })).toThrow(/PII_ACTIVE_KID/);
  });

  it.each([
    ["NEXT_PUBLIC_SITE_URL", "http://app.izcool.app"],
    ["NEXT_PUBLIC_SITE_URL", "https://localhost:3000"],
    ["TRUSTED_IP_HEADER", ""],
    ["CRON_SECRET", ""],
  ])("fails closed in production when %s is %j", (name, value) => {
    expect(() => parseServerEnv({ ...production, [name]: value })).toThrow(new RegExp(name));
  });

  it("D119: ADMIN_SITE_URL is optional, blank counts as unset and production needs https and another hostname", () => {
    expect(parseServerEnv(valid).ADMIN_SITE_URL).toBeUndefined();
    expect(parseServerEnv({ ...valid, ADMIN_SITE_URL: "  " }).ADMIN_SITE_URL).toBeUndefined();
    expect(parseServerEnv({ ...production, ADMIN_SITE_URL: "https://admin.izcool.app" }).ADMIN_SITE_URL).toBe("https://admin.izcool.app");
    expect(() => parseServerEnv({ ...valid, ADMIN_SITE_URL: "not a url" })).toThrow(/ADMIN_SITE_URL/);
    expect(() => parseServerEnv({ ...production, ADMIN_SITE_URL: "http://admin.izcool.app" })).toThrow(/ADMIN_SITE_URL/);
    expect(() => parseServerEnv({ ...production, ADMIN_SITE_URL: "https://APP.izcool.app/" })).toThrow(/ADMIN_SITE_URL/);
    expect(() => parseServerEnv({ ...valid, ADMIN_SITE_URL: "http://localhost:3001" })).not.toThrow();
  });

  it("D124: MARKETING_SITE_URL is optional, blank counts as unset and production needs https and its own hostname", () => {
    expect(parseServerEnv(valid).MARKETING_SITE_URL).toBeUndefined();
    expect(parseServerEnv({ ...valid, MARKETING_SITE_URL: "  " }).MARKETING_SITE_URL).toBeUndefined();
    expect(parseServerEnv({ ...production, MARKETING_SITE_URL: "https://izcool.example" }).MARKETING_SITE_URL).toBe("https://izcool.example");
    expect(() => parseServerEnv({ ...valid, MARKETING_SITE_URL: "not a url" })).toThrow(/MARKETING_SITE_URL/);
    expect(() => parseServerEnv({ ...production, MARKETING_SITE_URL: "http://izcool.example" })).toThrow(/MARKETING_SITE_URL/);
    expect(() => parseServerEnv({ ...production, MARKETING_SITE_URL: "https://www.app.izcool.app" })).toThrow(/MARKETING_SITE_URL/);
  });

  it("keeps observability optional, treats blanks as unset and defaults the PostHog host to the EU region", () => {
    const env = parseServerEnv({ ...valid, SENTRY_DSN: "", NEXT_PUBLIC_SENTRY_DSN: "", NEXT_PUBLIC_POSTHOG_KEY: "", POSTHOG_HOST: "", NEXT_PUBLIC_APP_ENV: "" });
    expect(env.SENTRY_DSN).toBeUndefined();
    expect(env.NEXT_PUBLIC_POSTHOG_KEY).toBeUndefined();
    expect(env.NEXT_PUBLIC_APP_ENV).toBeUndefined();
    expect(env.POSTHOG_HOST).toBe("https://eu.i.posthog.com");
    const set = parseServerEnv({ ...valid, SENTRY_DSN: "https://k@o1.ingest.sentry.io/1", NEXT_PUBLIC_POSTHOG_KEY: "phc_x", POSTHOG_HOST: "https://us.i.posthog.com", NEXT_PUBLIC_APP_ENV: "test" });
    expect(set.SENTRY_DSN).toBe("https://k@o1.ingest.sentry.io/1");
    expect(set.POSTHOG_HOST).toBe("https://us.i.posthog.com");
    expect(set.NEXT_PUBLIC_APP_ENV).toBe("test");
    expect(() => parseServerEnv({ ...valid, POSTHOG_HOST: "not a url" })).toThrow(/POSTHOG_HOST/);
    expect(() => parseServerEnv({ ...valid, NEXT_PUBLIC_APP_ENV: "staging" })).toThrow(/NEXT_PUBLIC_APP_ENV/);
  });

  it("never echoes secret values in the error message", () => {
    try {
      parseServerEnv({ ...valid, SUPABASE_SECRET_KEY: "tiny" });
    } catch (error) {
      expect(String(error)).toContain("SUPABASE_SECRET_KEY");
      expect(String(error)).not.toContain("tiny");
    }
  });
});

describe("optional variables left blank count as unset", () => {
  it("alert and mail settings", () => {
    const env = parseServerEnv({ ...valid, RESEND_API_KEY: "", EMAIL_FROM: "", ALERT_EMAIL_TO: "" });
    expect(env.RESEND_API_KEY).toBeUndefined();
    expect(env.ALERT_EMAIL_TO).toBeUndefined();
    expect(env.EMAIL_FROM).toBe("Izcool pass <nao-responda@izcool.com.br>");
  });

  it("the enum that once crashed production, and the other defaulted or constrained options", () => {
    const env = parseServerEnv({
      ...valid,
      ASAAS_ENV: "",
      DIRECT_DATABASE_URL: "",
      RETENTION_CRON_ENABLED: "",
      MAINTENANCE_MODE: "",
      MAINTENANCE_RETRY_AFTER: "",
      DEFAULT_TIME_ZONE: "  ",
    });
    expect(env.ASAAS_ENV).toBeUndefined();
    expect(env.DIRECT_DATABASE_URL).toBeUndefined();
    expect(env.RETENTION_CRON_ENABLED).toBe("off");
    expect(env.MAINTENANCE_MODE).toBe("off");
    expect(env.MAINTENANCE_RETRY_AFTER).toBe(600);
    expect(env.DEFAULT_TIME_ZONE).toBe("America/Sao_Paulo");
  });

  it("still validates values that are present", () => {
    expect(parseServerEnv({ ...valid, ALERT_EMAIL_TO: "ops@example.com", RESEND_API_KEY: "re_x", EMAIL_FROM: "A <a@b.co>" })).toMatchObject({
      ALERT_EMAIL_TO: ["ops@example.com"],
      RESEND_API_KEY: "re_x",
      EMAIL_FROM: "A <a@b.co>",
    });
    expect(() => parseServerEnv({ ...valid, ASAAS_ENV: "staging" })).toThrow(/ASAAS_ENV/);
  });
});

describe("ALERT_EMAIL_TO is a lenient list (a typo never crashes a request)", () => {
  it("accepts one address or a comma-separated list, trimmed", () => {
    expect(parseServerEnv({ ...valid, ALERT_EMAIL_TO: "ops@example.com" }).ALERT_EMAIL_TO).toEqual(["ops@example.com"]);
    expect(parseServerEnv({ ...valid, ALERT_EMAIL_TO: " a@example.com ,b@example.com,, " }).ALERT_EMAIL_TO).toEqual(["a@example.com", "b@example.com"]);
  });

  it("drops invalid entries and warns once, counts only, never an address", () => {
    const warn = vi.spyOn(log, "warn").mockImplementation(() => undefined);
    const first = parseServerEnv({ ...valid, ALERT_EMAIL_TO: "ops@example.com, nao-e-email" });
    expect(first.ALERT_EMAIL_TO).toEqual(["ops@example.com"]);
    parseServerEnv({ ...valid, ALERT_EMAIL_TO: "outro-invalido" });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warn.mock.calls)).not.toContain("nao-e-email");
    expect(JSON.stringify(warn.mock.calls)).not.toContain("ops@example.com");
    warn.mockRestore();
  });

  it("no valid entry at all means no alerts, without throwing", () => {
    const warn = vi.spyOn(log, "warn").mockImplementation(() => undefined);
    expect(parseServerEnv({ ...valid, ALERT_EMAIL_TO: "not-an-email" }).ALERT_EMAIL_TO).toBeUndefined();
    expect(parseServerEnv({ ...valid, ALERT_EMAIL_TO: " , " }).ALERT_EMAIL_TO).toBeUndefined();
    warn.mockRestore();
  });
});

describe("demo mode (D121)", () => {
  const secret = "s".repeat(32);

  it("is off by default and when left blank", () => {
    expect(parseServerEnv(valid).DEMO_MODE).toBe("off");
    expect(parseServerEnv({ ...valid, DEMO_MODE: "", DEMO_LOGIN_SECRET: "" })).toMatchObject({ DEMO_MODE: "off", DEMO_LOGIN_SECRET: undefined });
  });

  it("needs a login secret of 32+ characters when on", () => {
    expect(() => parseServerEnv({ ...valid, DEMO_MODE: "on" })).toThrow("DEMO_LOGIN_SECRET");
    expect(() => parseServerEnv({ ...valid, DEMO_MODE: "on", DEMO_LOGIN_SECRET: "short" })).toThrow("at least 32");
    expect(parseServerEnv({ ...valid, DEMO_MODE: "on", DEMO_LOGIN_SECRET: secret }).DEMO_MODE).toBe("on");
  });

  it("refuses an admin address when on", () => {
    expect(() => parseServerEnv({ ...valid, DEMO_MODE: "on", DEMO_LOGIN_SECRET: secret, ADMIN_SITE_URL: "https://admin.demo.example.com" })).toThrow("ADMIN_SITE_URL");
  });

  it("a short secret is fine while demo mode is off", () => {
    expect(parseServerEnv({ ...valid, DEMO_LOGIN_SECRET: "short" }).DEMO_MODE).toBe("off");
  });
});

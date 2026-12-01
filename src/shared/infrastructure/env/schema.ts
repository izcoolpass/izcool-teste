import { z } from "zod";
import { log } from "@/shared/infrastructure/logger";

/**
 * Boot-time environment contract. Pure (no process access) so it can be unit-tested.
 * Production is fail-closed: every security-relevant secret is mandatory and has no fallback
 * (SPECKS V18, V19, V25). Backlog integrations are optional until their adapter ships.
 */

const base64Key32 = z
  .string()
  .refine((v) => Buffer.from(v, "base64").length === 32, "must be base64 of exactly 32 bytes");

/** JSON keyring `{ "<kid>": "<base64 32B>" }` — the kid is embedded in every sealed value for rotation. */
const keyring = z
  .string()
  .transform((raw, ctx) => {
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      ctx.addIssue({ code: "custom", message: "must be a JSON object" });
      return z.NEVER;
    }
  })
  .pipe(z.record(z.string().regex(/^[a-z0-9]{1,16}$/), base64Key32))
  .refine((ring) => Object.keys(ring).length > 0, "must contain at least one key");

/** A variable left blank in a dashboard arrives as "" and must count as unset (an empty ASAAS_ENV once crashed production). */
const blankIsUnset = (value: unknown) => (typeof value === "string" && value.trim() === "" ? undefined : value);

let alertRecipientsWarned = false;

/**
 * D118: `ALERT_EMAIL_TO` is a comma-separated list. A typo in a dashboard must never crash every
 * request, so invalid entries are dropped (one warning per process, counts only, never an address)
 * and no valid entry at all means "no alerts".
 */
function alertRecipients(value: unknown): string[] | undefined {
  if (typeof value !== "string") return undefined;
  const entries = value.split(",").map((entry) => entry.trim()).filter((entry) => entry !== "");
  const valid = entries.filter((entry) => z.email().safeParse(entry).success);
  if (valid.length < entries.length && !alertRecipientsWarned) {
    alertRecipientsWarned = true;
    log.warn("ALERT_EMAIL_TO has invalid entries that were ignored", { invalid: entries.length - valid.length, valid: valid.length });
  }
  return valid.length > 0 ? valid : undefined;
}

const optionalString = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v : undefined));

const rawSchema = z.object({
  APP_ENV: z.enum(["local", "test", "production"]),
  NEXT_PUBLIC_SITE_URL: z.url(),
  /** D119: the super admin's own address. Unset (or blank) = single-address mode, everything behaves as before. */
  ADMIN_SITE_URL: z.preprocess(blankIsUnset, z.url().optional()),
  /** D124: the marketing site's own address (izcool.com.br). Unset (or blank) = the site is only reachable under /site (previews, local, test). */
  MARKETING_SITE_URL: z.preprocess(blankIsUnset, z.url().optional()),
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(20),
  SUPABASE_SECRET_KEY: z.string().min(20),
  /** Runtime connection. On Vercel this must be the Shared Pooler (IPv4, port 6543). */
  DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, "must be a postgres:// URL"),
  /** Direct connection (port 5432) used only by drizzle-kit for migrations; optional at runtime. */
  DIRECT_DATABASE_URL: z.preprocess(blankIsUnset, z.string().regex(/^postgres(ql)?:\/\//, "must be a postgres:// URL").optional()),

  COOKIE_KEYS: keyring,
  COOKIE_ACTIVE_KID: z.string().min(1),
  PII_KEYS: keyring,
  PII_ACTIVE_KID: z.string().min(1),
  /** HMAC key for deterministic lookup digests (CPF, codes, PINs). Rotating it means re-digesting. */
  PII_HMAC_KEY: base64Key32,

  TRUSTED_IP_HEADER: optionalString,
  CRON_SECRET: optionalString,
  /** D60: the scheduled retention purge stays off until this is "on" (the screen is the default path). */
  RETENTION_CRON_ENABLED: z.preprocess(blankIsUnset, z.enum(["on", "off"]).default("off")),
  DEFAULT_TIME_ZONE: z.preprocess(blankIsUnset, z.string().default("America/Sao_Paulo")),

  MAINTENANCE_MODE: z.preprocess(blankIsUnset, z.enum(["on", "off"]).default("off")),
  MAINTENANCE_RETRY_AFTER: z.preprocess(blankIsUnset, z.coerce.number().int().positive().default(600)),
  MAINTENANCE_BYPASS_TOKEN: optionalString,

  CSP_REPORT_URI: optionalString,

  /** D121: the sales demo. "on" = one-click personas, banner, no e-mail, no uploads, no /admin. Off everywhere else. */
  DEMO_MODE: z.preprocess(blankIsUnset, z.enum(["on", "off"]).default("off")),
  /** D121: derives the fictional accounts' passwords (HMAC); never leaves the server. */
  DEMO_LOGIN_SECRET: optionalString,

  // Observability (R1). All optional: without a DSN / key the SDKs are inert. SENTRY_AUTH_TOKEN (and
  // SENTRY_ORG / SENTRY_PROJECT) are read by next.config.ts at BUILD time only, so they are not here.
  SENTRY_DSN: optionalString,
  /** Browser DSN, inlined at build (client code cannot call serverEnv). Usually the same value as SENTRY_DSN. */
  NEXT_PUBLIC_SENTRY_DSN: optionalString,
  /** Browser copy of APP_ENV (client code cannot read APP_ENV): tags Sentry events. */
  NEXT_PUBLIC_APP_ENV: optionalString.pipe(z.enum(["local", "test", "production"]).optional()),
  /** Set by Vercel on every deployment; shown (7 chars) by /api/health. */
  VERCEL_GIT_COMMIT_SHA: optionalString,
  NEXT_PUBLIC_POSTHOG_KEY: optionalString,
  POSTHOG_HOST: optionalString.transform((v) => v ?? "https://eu.i.posthog.com").pipe(z.url()),

  // Backlog seams — optional until the adapter is switched on (plan §6).
  UPSTASH_REDIS_REST_URL: optionalString,
  UPSTASH_REDIS_REST_TOKEN: optionalString,
  TURNSTILE_SITE_KEY: optionalString,
  TURNSTILE_SECRET_KEY: optionalString,
  /** Resend HTTP API key: delivers the outbox `email.notice` mails (alerts, support notices). Without it they fail with a clear reason. */
  RESEND_API_KEY: optionalString,
  /** Sender of those mails. */
  EMAIL_FROM: optionalString.transform((v) => v ?? "Izcool pass <nao-responda@izcool.com.br>"),
  /** D118: who receives the alert mails (new server error, critical event): one address or a comma-separated list. Change it in the dashboard, no code. Unset = no alerts. */
  ALERT_EMAIL_TO: z.preprocess(alertRecipients, z.array(z.string()).optional()),
  /** D150: Web Push (VAPID). Set both keys or neither; without them the alerts on the phone stay off and the inbox keeps working. */
  VAPID_PUBLIC_KEY: optionalString,
  VAPID_PRIVATE_KEY: optionalString,
  VAPID_SUBJECT: optionalString.transform((v) => v ?? "mailto:contato@izcool.com.br"),
  ASAAS_API_KEY: optionalString,
  ASAAS_ENV: z.preprocess(blankIsUnset, z.enum(["sandbox", "production"]).optional()),
  ASAAS_WEBHOOK_TOKEN: optionalString,
});

export const serverEnvSchema = rawSchema.superRefine((env, ctx) => {
  const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });

  if (!(env.COOKIE_ACTIVE_KID in env.COOKIE_KEYS)) issue("COOKIE_ACTIVE_KID", "must be a key of COOKIE_KEYS");
  if (!(env.PII_ACTIVE_KID in env.PII_KEYS)) issue("PII_ACTIVE_KID", "must be a key of PII_KEYS");
  if (env.MAINTENANCE_BYPASS_TOKEN && env.MAINTENANCE_BYPASS_TOKEN.length < 24) {
    issue("MAINTENANCE_BYPASS_TOKEN", "must be at least 24 characters");
  }
  if (env.CRON_SECRET && env.CRON_SECRET.length < 32) issue("CRON_SECRET", "must be at least 32 characters");

  if (Boolean(env.VAPID_PUBLIC_KEY) !== Boolean(env.VAPID_PRIVATE_KEY)) {
    issue(env.VAPID_PUBLIC_KEY ? "VAPID_PRIVATE_KEY" : "VAPID_PUBLIC_KEY", "VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY must be set together");
  }
  if (env.VAPID_PUBLIC_KEY && !/^[A-Za-z0-9_-]{87}$/.test(env.VAPID_PUBLIC_KEY)) issue("VAPID_PUBLIC_KEY", "must be a base64url P-256 public key (87 characters)");
  if (env.VAPID_PRIVATE_KEY && !/^[A-Za-z0-9_-]{43}$/.test(env.VAPID_PRIVATE_KEY)) issue("VAPID_PRIVATE_KEY", "must be a base64url P-256 private key (43 characters)");
  if (!/^(mailto:[^\s@]+@[^\s@]+|https:\/\/\S+)$/.test(env.VAPID_SUBJECT)) issue("VAPID_SUBJECT", "must be a mailto: address or an https: URL");

  if (env.DEMO_MODE === "on") {
    if (!env.DEMO_LOGIN_SECRET) issue("DEMO_LOGIN_SECRET", "is required when DEMO_MODE is on");
    else if (env.DEMO_LOGIN_SECRET.length < 32) issue("DEMO_LOGIN_SECRET", "must be at least 32 characters");
    if (env.ADMIN_SITE_URL) issue("ADMIN_SITE_URL", "must be unset when DEMO_MODE is on");
    if (env.MARKETING_SITE_URL) issue("MARKETING_SITE_URL", "must be unset when DEMO_MODE is on");
  }

  if (env.APP_ENV === "production") {
    if (!env.NEXT_PUBLIC_SITE_URL.startsWith("https://")) issue("NEXT_PUBLIC_SITE_URL", "must be https in production");
    if (/localhost|127\.0\.0\.1/.test(env.NEXT_PUBLIC_SITE_URL)) issue("NEXT_PUBLIC_SITE_URL", "cannot be localhost in production");
    if (env.ADMIN_SITE_URL) {
      if (!env.ADMIN_SITE_URL.startsWith("https://")) issue("ADMIN_SITE_URL", "must be https in production");
      if (new URL(env.ADMIN_SITE_URL).hostname.toLowerCase() === new URL(env.NEXT_PUBLIC_SITE_URL).hostname.toLowerCase()) {
        issue("ADMIN_SITE_URL", "must have a different hostname than NEXT_PUBLIC_SITE_URL");
      }
    }
    if (env.MARKETING_SITE_URL) {
      if (!env.MARKETING_SITE_URL.startsWith("https://")) issue("MARKETING_SITE_URL", "must be https in production");
      const marketing = new URL(env.MARKETING_SITE_URL).hostname.toLowerCase().replace(/^www\./, "");
      const taken = [env.NEXT_PUBLIC_SITE_URL, env.ADMIN_SITE_URL].filter((u): u is string => Boolean(u)).map((u) => new URL(u).hostname.toLowerCase());
      if (taken.includes(marketing)) issue("MARKETING_SITE_URL", "must have a different hostname than the app and admin addresses");
    }
    if (!env.TRUSTED_IP_HEADER) issue("TRUSTED_IP_HEADER", "is required in production");
    if (!env.CRON_SECRET) issue("CRON_SECRET", "is required in production");
  }
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

/** Parses and returns a readable error listing only variable names (never values). */
export function parseServerEnv(source: Record<string, string | undefined>): ServerEnv {
  const result = serverEnvSchema.safeParse(source);
  if (!result.success) {
    const lines = result.error.issues.map((i) => `  - ${i.path.join(".") || "(root)"}: ${i.message}`);
    throw new Error(`Invalid environment configuration:\n${lines.join("\n")}`);
  }
  return result.data;
}

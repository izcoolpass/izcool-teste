import { vi } from "vitest";
import type { Profile } from "@/modules/identity";
import type { SupportActor, SupportDeps, SupportTarget } from "@/modules/support/application/ports";

export const ADMIN_ID = "11111111-1111-4111-8111-111111111111";
export const TARGET_ID = "22222222-2222-4222-8222-222222222222";

export const ADMIN: SupportActor = { accountId: ADMIN_ID, email: "admin@izcool.test", requestIp: "203.0.113.9", isSuperAdmin: true };
export const NOT_SUPER: SupportActor = { ...ADMIN, isSuperAdmin: false };

export const TARGET: SupportTarget = { id: TARGET_ID, fullName: "Maria Souza", email: "maria@gmail.com", status: "active", isSuperAdmin: false };

export const CARD_PROFILE: Profile = { kind: "card", id: "33333333-3333-4333-8333-333333333333", memberKind: "student", status: "active", schoolId: "44444444-4444-4444-8444-444444444444", scopeName: "Escola Modelo", clientKind: "school" };
export const CARD_KEY = `c:${CARD_PROFILE.id}`;
export const WINDOW_ID = "55555555-5555-4555-8555-555555555555";

export const REASON = "Pessoa perdeu o acesso ao e-mail, confirmado por WhatsApp.";

/** Fakes for every port; `overrides` replaces single methods. All calls are vi.fn, so tests assert on them. */
export function makeDeps(overrides: { store?: Partial<SupportDeps["store"]>; closures?: Partial<SupportDeps["closures"]>; auth?: Partial<SupportDeps["auth"]>; limiterAllowed?: boolean; blockedBuckets?: string[] } = {}) {
  const deps = {
    store: {
      search: vi.fn(async () => []),
      list: vi.fn(async () => ({ rows: [], total: 0, page: 1, pageCount: 1 })),
      detail: vi.fn(async () => null),
      target: vi.fn(async () => TARGET),
      emailTaken: vi.fn(async () => false),
      partnerIdsOf: vi.fn(async () => [] as string[]),
      recentLoginIps: vi.fn(async () => [] as string[]),
      recordPasswordReset: vi.fn(async () => undefined),
      signOutEverywhere: vi.fn(async () => ({ sessions: 2 })),
      changeEmail: vi.fn(async () => "ok" as const),
      setStatus: vi.fn(async () => "ok" as const),
      resendInvite: vi.fn(async () => "queued" as const),
      unlockAttempts: vi.fn(async () => ({ limitRows: 3, attendantsReset: 0 })),
      ...overrides.store,
    },
    closures: {
      openCount: vi.fn(async () => 0),
      list: vi.fn(async () => ({ rows: [], total: 0, page: 1, pageCount: 1 })),
      find: vi.fn(async () => null),
      rolesOf: vi.fn(async () => []),
      soleAdminOf: vi.fn(async () => []),
      progress: vi.fn(async () => true),
      cancel: vi.fn(async () => true),
      conclude: vi.fn(async () => ({ kind: "ok" as const, rolesRemoved: 1 })),
      ...overrides.closures,
    },
    impersonation: {
      profilesOf: vi.fn(async (): Promise<readonly Profile[]> => [CARD_PROFILE]),
      start: vi.fn(async (_admin: unknown, _targetId: string, _profileKey: string, _reason: string) => WINDOW_ID),
    },
    auth: {
      confirmPassword: vi.fn(async () => "ok" as const),
      sendRecovery: vi.fn(async () => undefined),
      setEmail: vi.fn(async () => "ok" as const),
      ...overrides.auth,
    },
    // `limiterAllowed: false` blocks every bucket; `blockedBuckets` blocks only the named ones.
    limiter: {
      hit: vi.fn(async (checks: ReadonlyArray<{ rule: { bucket: string } }>, _options?: { failClosed?: boolean }) =>
        overrides.limiterAllowed === false || checks.some((c) => overrides.blockedBuckets?.includes(c.rule.bucket)) ? { allowed: false, retryAfterSeconds: 600 } : { allowed: true, retryAfterSeconds: 0 },
      ),
    },
    events: { record: vi.fn(async () => undefined) },
    digest: vi.fn((value: string, domain: string) => `${domain}:${value}`),
    deliverSoon: vi.fn(),
  };
  return deps satisfies SupportDeps;
}

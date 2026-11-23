import { describe, expect, it } from "vitest";
import { resolveSecurityEvents, type ResolveActor, type ResolveScope, type ResolveStore } from "@/modules/security/application/resolve-events";

const EVENT = "6f1d9a52-9a0e-4c6a-8d9b-1c2d3e4f5a6b";
const admin: ResolveActor = { accountId: "00000000-0000-4000-8000-000000000001", requestIp: null, isSuperAdmin: true };

function store(count: number) {
  const calls: Array<{ scope: ResolveScope; reason: string }> = [];
  const fake: ResolveStore = {
    async resolve(_actor, scope, reason) {
      calls.push({ scope, reason });
      return count;
    },
  };
  return { fake, calls };
}

describe("resolveSecurityEvents", () => {
  it("only the platform super admin may verify events, and nothing is written for anyone else", async () => {
    const { fake, calls } = store(1);
    const out = await resolveSecurityEvents(fake, { ...admin, isSuperAdmin: false }, { scope: "critical", reason: "Conferido pela equipe hoje." });
    expect(out).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(calls).toHaveLength(0);
  });

  it("needs a reason of at least 10 characters (it goes to the audit trail) and a real event id for one event", async () => {
    const { fake, calls } = store(1);
    const short = await resolveSecurityEvents(fake, admin, { scope: "critical", reason: "ok" });
    expect(short).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED", fields: { reason: [expect.any(String)] } } });
    const badId = await resolveSecurityEvents(fake, admin, { scope: "one", eventId: "não-é-uuid", reason: "Conferido pela equipe hoje." });
    expect(badId).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED", fields: { eventId: [expect.any(String)] } } });
    expect(calls).toHaveLength(0);
  });

  it("passes the scope and the trimmed reason to the store and reports how many were verified", async () => {
    const one = store(1);
    expect(await resolveSecurityEvents(one.fake, admin, { scope: "one", eventId: EVENT, reason: "  Conferido pela equipe hoje.  " })).toEqual({ success: true, data: { resolved: 1 } });
    expect(one.calls).toEqual([{ scope: { kind: "one", eventId: EVENT }, reason: "Conferido pela equipe hoje." }]);

    const many = store(4);
    expect(await resolveSecurityEvents(many.fake, admin, { scope: "critical", reason: "Todos conferidos pela equipe." })).toEqual({ success: true, data: { resolved: 4 } });
    expect(many.calls[0]?.scope).toEqual({ kind: "critical" });
  });

  it("says so when there was nothing open to verify", async () => {
    const { fake } = store(0);
    expect(await resolveSecurityEvents(fake, admin, { scope: "one", eventId: EVENT, reason: "Conferido pela equipe hoje." })).toMatchObject({ success: false, error: { code: "PRECONDITION_FAILED", message: "Este evento já estava verificado." } });
    expect(await resolveSecurityEvents(fake, admin, { scope: "critical", reason: "Conferido pela equipe hoje." })).toMatchObject({ success: false, error: { message: "Não há eventos críticos esperando verificação." } });
  });
});

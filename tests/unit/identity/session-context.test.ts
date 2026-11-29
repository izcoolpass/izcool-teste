import { describe, expect, it } from "vitest";
import { parseSessionContext } from "@/modules/identity/infrastructure/session-context-repo";

const id = (n: number) => `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`;
const base = { account: { id: id(1), full_name: "Maria", email: "m@x.com", status: "active", mfa_required: false }, session_live: true, roles: [], cards: [] };

describe("session context dependents (D144)", () => {
  it("lists the holder's minor dependents as dependent profiles", () => {
    const ctx = parseSessionContext({ ...base, dependents: [{ id: id(2), school_id: id(3), status: "active", first_name: "Ana", scope_name: "Escola Modelo", client_kind: "company", holder_kind: "student" }] });
    expect(ctx?.profiles).toEqual([
      { kind: "dependent", id: id(2), memberId: id(2), schoolId: id(3), memberStatus: "active", firstName: "Ana", scopeName: "Ana · Escola Modelo", clientKind: "company", holderKind: "student" },
    ]);
  });

  it("an older database without the key yields no dependent profile", () => {
    expect(parseSessionContext(base)?.profiles).toEqual([]);
  });
});

describe("session context holder kind (D144)", () => {
  it("a dependent profile and a dependent card carry the holder kind; any other card has none", () => {
    const ctx = parseSessionContext({
      ...base,
      cards: [
        { id: id(4), kind: "dependent", status: "active", school_id: id(3), scope_name: "Escola Modelo", holder_kind: "employee" },
        { id: id(5), kind: "student", status: "active", school_id: id(3), scope_name: "Escola Modelo", holder_kind: null },
      ],
      dependents: [{ id: id(2), school_id: id(3), status: "active", first_name: "Ana", scope_name: "Escola Modelo", holder_kind: "employee" }],
    });
    expect(ctx?.profiles).toEqual([
      expect.objectContaining({ kind: "card", id: id(4), holderKind: "employee" }),
      expect.objectContaining({ kind: "card", id: id(5), holderKind: null }),
      expect.objectContaining({ kind: "dependent", id: id(2), holderKind: "employee" }),
    ]);
  });
});

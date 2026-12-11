import { describe, expect, it } from "vitest";
import { inboxScope } from "@/modules/notifications/domain/notification";

describe("inboxScope (D145, owner validation 2026-12-11)", () => {
  const account = "acc";
  it("a staff profile sees only the account's notices", () => {
    expect(inboxScope(account, { kind: "role", id: "ra" })).toEqual({ accountId: account, memberId: null, delegated: false });
  });
  it("an own card sees the account's notices and its card's", () => {
    expect(inboxScope(account, { kind: "card", id: "m1" })).toEqual({ accountId: account, memberId: "m1", delegated: false });
  });
  it("a guardian or dependent profile is delegated to the ward's card, never to the link id", () => {
    expect(inboxScope(account, { kind: "guardian", id: "g1", memberId: "m2" })).toEqual({ accountId: account, memberId: "m2", delegated: true });
    expect(inboxScope(account, { kind: "dependent", id: "m3", memberId: "m3" })).toEqual({ accountId: account, memberId: "m3", delegated: true });
  });
});

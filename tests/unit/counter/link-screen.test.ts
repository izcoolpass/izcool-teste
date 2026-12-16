import { describe, expect, it } from "vitest";
import { refusalText, type LinkRefusal } from "@/modules/counter/domain/link-refusal";
import { linkScreen, refusalTitle, refusalTone } from "@/modules/counter/domain/link-screen";

describe("linkScreen (D159)", () => {
  it("a link that does not open shows its own screen; no state at all reads as an unknown link", () => {
    expect(linkScreen({ reason: "store_paused", storeName: "Loja A" }, null)).toEqual({ kind: "closed", refusal: { reason: "store_paused", storeName: "Loja A" } });
    expect(linkScreen({ reason: "link_unknown" }, null)).toEqual({ kind: "closed", refusal: { reason: "link_unknown" } });
    expect(linkScreen(null, null)).toEqual({ kind: "closed", refusal: { reason: "link_unknown" } });
  });

  it("a device released for the store gets the PIN pad", () => {
    expect(linkScreen(null, "enrolled")).toEqual({ kind: "pin" });
  });

  it("every other device gets the store code form, with the reason when it was released before", () => {
    expect(linkScreen(null, "none")).toEqual({ kind: "code", notice: null });
    expect(linkScreen(null, "revoked")).toEqual({ kind: "code", notice: { reason: "device_revoked" } });
    expect(linkScreen(null, "expired")).toEqual({ kind: "code", notice: { reason: "device_expired" } });
    expect(linkScreen(null, "not_enrolled")).toEqual({ kind: "code", notice: { reason: "device_not_enrolled" } });
  });
});

describe("refusal headings", () => {
  const all: LinkRefusal[] = [
    { reason: "link_unknown" },
    { reason: "store_paused", storeName: "Loja A" },
    { reason: "device_not_enrolled" },
    { reason: "device_revoked" },
    { reason: "device_expired" },
    { reason: "wrong_store_code", attemptsLeft: 3 },
    { reason: "store_code_locked", until: "2026-12-11T17:35:00.000Z", untilLabel: "14h35" },
    { reason: "wrong_pin", attemptsLeft: 1 },
    { reason: "pin_locked", until: "2026-12-11T17:35:00.000Z", untilLabel: "14h35" },
  ];

  it("every refusal has its own title, and none points to the school", () => {
    const titles = all.map(refusalTitle);
    expect(new Set(titles).size).toBe(all.length);
    for (const r of all) expect(`${refusalTitle(r)} ${refusalText(r).message}`).not.toMatch(/instituicao|coordena/i);
  });

  it("locks and the pause are a wait (amber); mistakes are red", () => {
    expect(all.filter((r) => refusalTone(r) === "warning").map((r) => r.reason)).toEqual(["store_paused", "store_code_locked", "pin_locked"]);
  });
});

import { describe, expect, it } from "vitest";
import { chooserOrder, usableOffers, withPendency } from "@/modules/counter/domain/card-choice";

const card = (id: string, ok: boolean[], problems: string[] = []) => ({ id, problems, offers: ok.map((v) => ({ verdict: { ok: v } })) });

describe("counter card chooser (D140)", () => {
  it("counts the offers that work now and flags a pendency", () => {
    expect(usableOffers(card("a", [true, false, true]))).toBe(2);
    expect(withPendency(card("a", [true], ["cartao_vencido"]))).toBe(true);
  });

  it("lists usable cards first and keeps the server order otherwise", () => {
    const cards = [card("none", [false]), card("pending", [true], ["x"]), card("ok1", [true]), card("ok2", [false, true])];
    expect(chooserOrder(cards).map((c) => c.id)).toEqual(["ok1", "ok2", "none", "pending"]);
  });
});

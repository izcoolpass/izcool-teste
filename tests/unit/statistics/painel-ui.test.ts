import { describe, expect, it } from "vitest";
import { planHint } from "@/modules/statistics/ui/painel-school";
import { variationTrend } from "@/modules/statistics/ui/painel-tile";

describe("variationTrend", () => {
  it("has no arrow without a base, or when equal", () => {
    expect(variationTrend(null)).toEqual({ hint: "sem usos no mês passado até hoje para comparar" });
    expect(variationTrend(0).trend).toBeUndefined();
  });

  it("puts the sign in the text", () => {
    expect(variationTrend(0.25).trend).toEqual({ direction: "up", text: "+25%" });
    expect(variationTrend(-0.5).trend).toEqual({ direction: "down", text: "−50%" });
  });
});

describe("planHint", () => {
  it("flags the limit when reached", () => {
    expect(planHint(100, 100)).toEqual({ text: "de 100 no plano", full: true });
    expect(planHint(99, 1000)).toEqual({ text: "de 1.000 no plano", full: false });
    expect(planHint(5, 0).full).toBe(false);
  });
});

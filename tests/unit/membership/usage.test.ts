import { describe, expect, it } from "vitest";
import { usesLabel } from "@/modules/membership/domain/usage";

describe("usesLabel", () => {
  it("says none, one and many", () => {
    expect(usesLabel(0)).toBe("Nenhum uso");
    expect(usesLabel(1)).toBe("1 uso");
    expect(usesLabel(12)).toBe("12 usos");
  });
});

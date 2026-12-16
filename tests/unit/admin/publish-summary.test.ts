import { describe, expect, it } from "vitest";
import { formatIsoDay, publishSummary, STATUS_VIEW } from "../../../src/app/(areas)/admin/seguranca/documentos/_components/publish-summary";

describe("publish summary", () => {
  it("formats a calendar day without shifting time zones", () => {
    expect(formatIsoDay("2026-11-23")).toBe("23/11/2026");
    expect(formatIsoDay("garbage")).toBe("garbage");
  });

  it("says a same-day version takes effect now and a future one waits", () => {
    expect(publishSummary({ effectiveOn: "2026-11-23", today: "2026-11-23", requiresReacceptance: false }).when).toMatch(/agora/);
    expect(publishSummary({ effectiveOn: "2026-12-01", today: "2026-11-23", requiresReacceptance: false }).when).toContain("01/12/2026");
  });

  it("explains re-acceptance both ways", () => {
    expect(publishSummary({ effectiveOn: "2026-11-23", today: "2026-11-23", requiresReacceptance: true }).reacceptance).toMatch(/aceitar de novo/);
    expect(publishSummary({ effectiveOn: "2026-11-23", today: "2026-11-23", requiresReacceptance: false }).reacceptance).toMatch(/Ninguém/);
  });

  it("tells that a first version must be accepted by everyone it applies to", () => {
    const first = publishSummary({ effectiveOn: "2026-11-23", today: "2026-11-23", requiresReacceptance: false, firstVersion: true });
    expect(first.reacceptance).toMatch(/primeira versão/);
    expect(first.reacceptance).not.toMatch(/Ninguém/);
  });

  it("labels every status", () => {
    expect(Object.keys(STATUS_VIEW).sort()).toEqual(["agendada", "anterior", "vigente"]);
  });
});

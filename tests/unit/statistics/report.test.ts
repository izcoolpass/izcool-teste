import { describe, expect, it, vi } from "vitest";
import { buildNotice, noticePayload } from "@/shared/infrastructure/email/notice-email";
import type { OwnStatisticsData, ReportDeps, ReportStore } from "@/modules/statistics/application/ports";
import { monthlyReport, queueMonthlyReportNotices, REPORT_DOWNLOAD_RULE } from "@/modules/statistics/application/report";
import { monthLabel, monthStart, noticeMonth, reportFilename, reportMonthOptions, reportMonths, toWinAnsi } from "@/modules/statistics/domain/report-month";
import { renderReportPdf } from "@/modules/statistics/infrastructure/report-pdf";

const ID = "00000000-0000-4000-8000-000000000001";
const NOW = new Date("2026-11-30T15:00:00Z");

describe("report months", () => {
  it("lists the current month first and the 12 complete ones before it (São Paulo)", () => {
    const months = reportMonths(NOW);
    expect(months).toHaveLength(13);
    expect([months[0], months[1], months[12]]).toEqual(["2026-11", "2026-10", "2025-11"]);
  });

  it("uses São Paulo's calendar, not UTC's: 01:00Z on 1 December is still 30 November", () => {
    expect(reportMonths(new Date("2026-12-01T01:00:00Z"))[0]).toBe("2026-11");
    expect(reportMonths(new Date("2026-12-01T04:00:00Z"))[0]).toBe("2026-12");
  });

  it("names a month in pt-BR and builds the file name and the SQL date", () => {
    expect(monthLabel("2026-03")).toBe("março de 2026");
    expect(reportMonthOptions(NOW)[0]).toEqual({ value: "2026-11", label: "Novembro de 2026" });
    expect(reportFilename("2026-10")).toBe("relatorio-2026-10.pdf");
    expect(monthStart("2026-10")).toBe("2026-10-01");
  });
});

describe("day-1 notice month", () => {
  it("is the month that just ended on days 1 to 3 in São Paulo (a missed cron run catches up), and null after", () => {
    expect(noticeMonth(new Date("2026-12-01T10:00:00Z"))).toBe("2026-11");
    expect(noticeMonth(new Date("2027-01-01T05:00:00Z"))).toBe("2026-12");
    expect(noticeMonth(new Date("2026-12-01T01:00:00Z"))).toBeNull();
    expect(noticeMonth(new Date("2026-12-02T10:00:00Z"))).toBe("2026-11");
    expect(noticeMonth(new Date("2026-12-03T23:00:00Z"))).toBe("2026-11");
    expect(noticeMonth(new Date("2026-12-04T10:00:00Z"))).toBeNull();
    expect(noticeMonth(NOW)).toBeNull();
  });

  it("queues nothing and says why when it is not the first day", async () => {
    const queueNotices = vi.fn();
    const store = { readOwnMonth: vi.fn(), queueNotices } as ReportStore;
    expect(await queueMonthlyReportNotices({ store, now: () => NOW })).toEqual({ skipped: "not_first_day" });
    expect(queueNotices).not.toHaveBeenCalled();
  });

  it("on day 1 asks the store once for last month, with a copy that has no personal data", async () => {
    const queueNotices = vi.fn(async () => 3);
    const store = { readOwnMonth: vi.fn(), queueNotices } as ReportStore;
    const result = await queueMonthlyReportNotices({ store, now: () => new Date("2026-12-01T10:00:00Z") });
    expect(result).toEqual({ month: "2026-11", notified: 3 });
    expect(queueNotices).toHaveBeenCalledWith({ month: "2026-11", label: "novembro de 2026", title: "Relatório de novembro de 2026 pronto", body: expect.any(String) });
  });
});

describe("toWinAnsi", () => {
  it("keeps pt-BR accents and the WinAnsi extras, drops everything else", () => {
    expect(toWinAnsi("Ação, coração – “ok” • 12 €")).toBe("Ação, coração – “ok” • 12 €");
    expect(toWinAnsi("Loja 😀 日本 do João")).toBe("Loja do João");
    expect(toWinAnsi("a\nb\t c")).toBe("a b c");
  });
});

const data = (over: Partial<OwnStatisticsData> = {}): OwnStatisticsData => ({
  scopeName: "Padaria São João 😀 Ação",
  usage: { uses: { current: 40, previous: 30 }, savedCents: { current: 123456, previous: 0 }, courtesies: { current: 0, previous: 0 } },
  cards: null,
  ranking: { schools: [{ id: "a", name: "Escola Nova", detail: null, uses: 25 }], stores: [], offers: [{ id: "b", name: "10% no pão", detail: "Padaria", uses: 30 }], staff: [] },
  rhythm: { byWeekday: [1, 2, 3, 4, 5, 6, 7], byBand: [0, 0, 0, 1, 2, 3, 4, 5] },
  dependents: null,
  nps: [],
  customers: 12,
  ...over,
});

describe("monthlyReport use case", () => {
  const readOwnMonth = vi.fn(async () => data());
  const hit = vi.fn(async () => ({ allowed: true, retryAfterSeconds: 0 }));
  const deps = (over: Partial<ReportDeps> = {}): ReportDeps => ({
    store: { readOwnMonth, queueNotices: vi.fn() },
    limiter: { hit },
    render: vi.fn(async () => new Uint8Array([37, 80, 68, 70])),
    now: () => NOW,
    ...over,
  });
  const actor = { accountId: ID, scope: { kind: "loja" as const, id: "00000000-0000-4000-8000-0000000000aa" } };

  it("refuses a profile without a client, or of the other kind, before reading anything", async () => {
    readOwnMonth.mockClear();
    expect(await monthlyReport(deps(), { accountId: ID, scope: null }, "loja", { mes: "2026-10" })).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(await monthlyReport(deps(), actor, "escola", { mes: "2026-10" })).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(readOwnMonth).not.toHaveBeenCalled();
  });

  it("rejects a month that is missing, malformed or outside the 13 allowed, with a field error", async () => {
    for (const mes of [undefined, "", "2026-13", "2026-1", "abc", "2025-10", "2027-01", "2026-11-01"]) {
      const result = await monthlyReport(deps(), actor, "loja", { mes });
      expect(result, String(mes)).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED", fields: { mes: expect.any(Array) } } });
    }
    expect(readOwnMonth).not.toHaveBeenCalled();
  });

  it("reads the caller's own client (never the URL's), spends the rate budget and returns the PDF", async () => {
    const render = vi.fn(async () => new Uint8Array([1, 2, 3]));
    const result = await monthlyReport(deps({ render }), actor, "loja", { mes: "2026-10", loja: "ignored" });
    expect(readOwnMonth).toHaveBeenCalledWith({ accountId: ID, scope: actor.scope }, "2026-10");
    expect(hit).toHaveBeenCalledWith([{ rule: REPORT_DOWNLOAD_RULE, key: ID }], { failClosed: true });
    expect(render).toHaveBeenCalledWith(expect.objectContaining({ month: "2026-10", label: "outubro de 2026", kind: "loja", generatedOn: "30/11/2026" }));
    expect(result).toEqual({ success: true, data: { filename: "relatorio-2026-10.pdf", pdf: new Uint8Array([1, 2, 3]) } });
  });

  it("answers RATE_LIMITED with the wait, and FORBIDDEN when the role check inside the transaction fails", async () => {
    const limited = deps({ limiter: { hit: async () => ({ allowed: false, retryAfterSeconds: 120 }) } });
    expect(await monthlyReport(limited, actor, "loja", { mes: "2026-10" })).toMatchObject({ success: false, error: { code: "RATE_LIMITED", retryAfterSeconds: 120 } });
    const denied = deps({ store: { readOwnMonth: async () => "forbidden", queueNotices: vi.fn() } });
    expect(await monthlyReport(denied, actor, "loja", { mes: "2026-10" })).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
  });
});

describe("renderReportPdf", () => {
  const base = { month: "2026-10", label: "outubro de 2026", generatedOn: "30/11/2026" };

  it("draws a store report with accents, drops characters outside WinAnsi and produces a PDF", async () => {
    const bytes = await renderReportPdf({ ...base, kind: "loja", data: data({ nps: [{ id: "x", name: "Padaria", answers: 8, score: 50 }] }) });
    expect(Buffer.from(bytes.subarray(0, 5)).toString("latin1")).toBe("%PDF-");
    expect(bytes.length).toBeGreaterThan(1500);
  });

  it("draws a school report, and a store with too few NPS answers", async () => {
    const school = await renderReportPdf({
      ...base,
      kind: "escola",
      data: data({ scopeName: "Escola Nova", cards: { active: 200, activated: 150, withPhoto: 140 }, rhythm: null, customers: null, ranking: { schools: [], stores: [{ id: "s", name: "Loja ".repeat(40), detail: null, uses: 9 }], offers: [], staff: [] } }),
    });
    const store = await renderReportPdf({ ...base, kind: "loja", data: data() });
    expect(Buffer.from(school.subarray(0, 5)).toString("latin1")).toBe("%PDF-");
    expect(Buffer.from(store.subarray(0, 5)).toString("latin1")).toBe("%PDF-");
  });
});

describe("monthly_report e-mail (D153)", () => {
  const payload = (data: Record<string, string>) => noticePayload.parse({ kind: "monthly_report", to: "diretora@escola.test", data });

  it("is a link to the statistics page of the area, with the month and nothing personal", () => {
    const mail = buildNotice(payload({ month: "outubro de 2026", area: "escola" }), "https://app.izcool.test/");
    expect(mail?.subject).toBe("O relatório de outubro de 2026 do Izcool pass está pronto");
    expect(mail?.html).toContain('href="https://app.izcool.test/instituicao/estatisticas"');
    expect(mail?.text).toContain("https://app.izcool.test/instituicao/estatisticas");
    expect(buildNotice(payload({ month: "outubro de 2026", area: "parceiro" }), "https://app.izcool.test")?.html).toContain("/parceiro/estatisticas");
  });

  it("is not built without a month or for an unknown area", () => {
    expect(buildNotice(payload({ area: "escola" }), "https://app.izcool.test")).toBeNull();
    expect(buildNotice(payload({ month: "outubro de 2026", area: "admin" }), "https://app.izcool.test")).toBeNull();
  });
});

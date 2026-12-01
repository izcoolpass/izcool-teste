import { z } from "zod";
import { formatWait, type RateRule } from "@/modules/security";
import { fail, failFromZod, ok, type Result } from "@/shared/kernel/result";
import { monthLabel, noticeMonth, REPORT_MONTH_PATTERN, reportFilename, reportMonths } from "../domain/report-month";
import type { OwnStatisticsActor, ReportDeps, ReportStore } from "./ports";

/** The report is a heavy read plus a PDF: ten per five minutes per account. Fails closed. */
export const REPORT_DOWNLOAD_RULE = { bucket: "monthly_report.account", limit: 10, windowSeconds: 300 } satisfies RateRule;

const MONTH_HELP = "Escolha um mês da lista: os últimos 12 meses completos ou o mês atual.";

export interface ReportActor extends OwnStatisticsActor {
  requestIp?: string | null;
}

/**
 * D153: one month of the caller's own numbers as a PDF. The client comes from the verified profile (never the URL),
 * must be of the kind the route serves, and its role is checked again in the reading transaction. Only the month
 * comes from the query, and only the last 12 complete months plus the current one are accepted.
 */
export async function monthlyReport(
  deps: ReportDeps,
  actor: ReportActor,
  kind: "escola" | "loja",
  raw: Record<string, string | undefined>,
): Promise<Result<{ filename: string; pdf: Uint8Array }>> {
  const scope = actor.scope;
  if (!scope || scope.kind !== kind) return fail("FORBIDDEN");
  const now = deps.now();
  const allowed = reportMonths(now);
  const parsed = z
    .object({ mes: z.string(MONTH_HELP).regex(REPORT_MONTH_PATTERN, MONTH_HELP).refine((m) => allowed.includes(m), MONTH_HELP) })
    .safeParse({ mes: raw.mes });
  if (!parsed.success) return failFromZod(parsed.error);
  const month = parsed.data.mes;
  const verdict = await deps.limiter.hit([{ rule: REPORT_DOWNLOAD_RULE, key: actor.accountId }], { failClosed: true });
  if (!verdict.allowed) {
    return fail("RATE_LIMITED", { message: `Muitos relatórios seguidos. Aguarde ${formatWait(verdict.retryAfterSeconds)} e tente de novo.`, retryAfterSeconds: verdict.retryAfterSeconds });
  }
  const data = await deps.store.readOwnMonth({ accountId: actor.accountId, scope }, month);
  if (data === "forbidden") return fail("FORBIDDEN");
  const generatedOn = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" }).format(now);
  const pdf = await deps.render({ month, label: monthLabel(month), kind, generatedOn, data });
  return ok({ filename: reportFilename(month), pdf });
}

export type ReportNoticeOutcome = { skipped: "not_first_day" } | { month: string; notified: number };

/**
 * D153: on day 1 (São Paulo) tells every active school_admin and partner_owner account that last month's report is
 * ready, in the inbox and by e-mail (a link to the statistics page, no attachment, no personal data). One marker
 * row per (month, account, area) makes a second run the same day, or the same month, notify nobody new.
 */
export async function queueMonthlyReportNotices(deps: { store: ReportStore; now(): Date }): Promise<ReportNoticeOutcome> {
  const month = noticeMonth(deps.now());
  if (month === null) return { skipped: "not_first_day" };
  const label = monthLabel(month);
  const notified = await deps.store.queueNotices({ month, label, title: `Relatório de ${label} pronto`, body: "Baixe o PDF com os números do mês na tela de Estatísticas." });
  return { month, notified };
}

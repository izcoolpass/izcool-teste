/** D173 — the daily jobs of vercel.json, in the order they run. A test keeps both lists equal. */
export const DAILY_JOBS = [
  { job: "maintenance", label: "Limpeza do banco", what: "Apaga registros fora do prazo, prepara o ano seguinte e soma as métricas do dia." },
  { job: "photos", label: "Fotos antigas", what: "Apaga os arquivos de fotos trocadas e de rascunhos vencidos." },
  { job: "outbox", label: "E-mails", what: "Envia convites e avisos que ficaram na fila." },
  { job: "retention", label: "Retenção de dados", what: "Apaga cadastros com o prazo vencido, quando está ligada." },
  { job: "push", label: "Avisos no celular", what: "Envia aniversário, reconquista e o que ficou na fila." },
  { job: "monthly-report", label: "Relatório do mês", what: "Avisa, no começo do mês, que o relatório está pronto." },
] as const;

export type JobName = (typeof DAILY_JOBS)[number]["job"];

/** A day plus the hour Vercel may delay a run, with an hour to spare. */
export const JOB_LATE_AFTER_HOURS = 26;

export interface JobRow {
  job: string;
  trackedSince: string;
  lastRunAt: string | null;
  lastOkAt: string | null;
  lastError: string | null;
}

export type JobState = "ok" | "failed" | "late" | "waiting";

/** `late` wins over `failed`: it is what the uptime monitor reports. A job with no row counts as late. */
export function jobState(row: JobRow | undefined, now: Date): JobState {
  if (!row) return "late";
  if (now.getTime() - Date.parse(row.lastOkAt ?? row.trackedSince) > JOB_LATE_AFTER_HOURS * 3_600_000) return "late";
  if (row.lastError !== null) return "failed";
  return row.lastOkAt ? "ok" : "waiting";
}

export function anyJobLate(rows: readonly JobRow[], now: Date): boolean {
  return DAILY_JOBS.some(({ job }) => jobState(rows.find((r) => r.job === job), now) === "late");
}

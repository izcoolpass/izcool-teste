import { DAILY_JOBS, jobState, type JobRow, type JobState } from "@/modules/security";
import { Badge, type BadgeTone } from "@/shared/ui/badge";
import { DataTable, type Column } from "@/shared/ui/data-table";
import { whenLabel } from "../_filters/filter-fields";

const STATE: Record<JobState | "off", { label: string; tone: BadgeTone }> = {
  ok: { label: "Em dia", tone: "success" },
  failed: { label: "Falhou", tone: "danger" },
  late: { label: "Atrasada", tone: "danger" },
  waiting: { label: "Ainda não rodou", tone: "neutral" },
  off: { label: "Desligada", tone: "neutral" },
};

interface Row {
  job: string;
  label: string;
  what: string;
  state: keyof typeof STATE;
  row: JobRow | undefined;
}

const when = (iso: string | null | undefined) => (iso ? <span className="tabular whitespace-nowrap">{whenLabel(iso)}</span> : <span className="text-muted-foreground">—</span>);

const columns: readonly Column<Row>[] = [
  { key: "job", header: "Tarefa", hideOnCard: true, cell: (r) => <span className="font-semibold">{r.label}</span> },
  { key: "state", header: "Situação", cell: (r) => <Badge tone={STATE[r.state].tone}>{STATE[r.state].label}</Badge> },
  { key: "ok", header: "Última vez que deu certo", cell: (r) => when(r.row?.lastOkAt) },
  { key: "what", header: "O que faz", cell: (r) => (r.row?.lastError ? <span className="break-words">{r.what} Último erro: {r.row.lastError}</span> : r.what) },
];

export function JobsTable({ rows, retentionOn, now }: { rows: readonly JobRow[]; retentionOn: boolean; now: Date }) {
  const jobs = DAILY_JOBS.map(({ job, label, what }): Row => {
    const row = rows.find((r) => r.job === job);
    const state = jobState(row, now);
    // Retention runs every day and answers "disabled": on time, but nothing is erased.
    return { job, label, what, row, state: job === "retention" && !retentionOn && state === "ok" ? "off" : state };
  });
  return <DataTable caption="Tarefas diárias e quando deram certo pela última vez" columns={columns} rows={jobs} rowKey={(r) => r.job} cardTitle={(r) => r.label} empty={null} />;
}

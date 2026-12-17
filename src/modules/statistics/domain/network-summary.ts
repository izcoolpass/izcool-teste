import { formatBrl, type Cents } from "@/shared/domain/money";

/** D181 - the month's summary a network's administrators get in the inbox: totals only, never a person (D99). */
export interface NetworkSummaryFigures {
  units: number;
  /** Active cards now. */
  members: number;
  /** Approved uses in the month. */
  uses: number;
  savedCents: Cents;
  /** Units suspended or with an alert now. */
  problems: number;
}

const plural = (n: number, one: string, many: string): string => `${n.toLocaleString("pt-BR")} ${n === 1 ? one : many}`;

/** `label` is the month as "novembro de 2026". The title fits the inbox's 120 characters, the body its 500. */
export function networkSummaryNotice(network: string, label: string, f: NetworkSummaryFigures): { title: string; body: string } {
  const problems = f.problems === 0 ? "Nenhuma unidade com problema agora." : `${plural(f.problems, "unidade com problema", "unidades com problema")} agora.`;
  return {
    title: `Resumo de ${label}: ${network}`.slice(0, 120),
    body: [
      `${plural(f.units, "unidade", "unidades")} na rede e ${plural(f.members, "membro ativo", "membros ativos")} agora.`,
      `Em ${label}: ${plural(f.uses, "uso aprovado", "usos aprovados")} e economia estimada de ${formatBrl(f.savedCents)}.`,
      problems,
    ].join(" ").slice(0, 500),
  };
}

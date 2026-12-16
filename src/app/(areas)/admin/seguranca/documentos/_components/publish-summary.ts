import type { VersionStatus } from "@/modules/privacy";

/** `2026-11-23` → `23/11/2026` (the date is a calendar day, not an instant: no time zone shifts). */
export function formatIsoDay(day: string): string {
  const [y, m, d] = day.split("-");
  return y && m && d ? `${d}/${m}/${y}` : day;
}

export const STATUS_VIEW: Record<VersionStatus, { label: string; tone: "success" | "info" | "neutral" }> = {
  vigente: { label: "Vigente", tone: "success" },
  agendada: { label: "Agendada", tone: "info" },
  anterior: { label: "Anterior", tone: "neutral" },
};

/** The two lines the publish dialog shows: when it takes effect and who has to accept again. */
export function publishSummary(input: { effectiveOn: string; today: string; requiresReacceptance: boolean; firstVersion?: boolean }): { when: string; reacceptance: string } {
  const future = input.effectiveOn > input.today;
  return {
    when: future ? `Entra em vigor em ${formatIsoDay(input.effectiveOn)}. Até lá, a versão atual continua valendo.` : "Entra em vigor agora, hoje.",
    // A first version has no previous acceptance: everyone it applies to must accept it on their next visit.
    reacceptance: input.firstVersion
      ? "É a primeira versão: todas as pessoas a quem este documento se aplica precisarão aceitar no próximo acesso."
      : input.requiresReacceptance
      ? "Quem aceitou a versão anterior precisará aceitar de novo para continuar usando o Izcool pass."
      : "Ninguém precisa aceitar de novo: é uma correção pequena.",
  };
}

import Link from "next/link";
import type { MemberPage } from "@/modules/membership";
import type { ClientTerms } from "@/shared/domain/client-terms";
import { formatInteger } from "@/shared/ui/format";
import { Meter, StatCard, StatGrid } from "@/shared/ui/stats";

type Counts = MemberPage["counts"];
type KindCounts = Counts["student"];

const sum = (a: KindCounts, b: KindCounts): KindCounts => ({ all: a.all + b.all, active: a.active + b.active, activated: a.activated + b.activated });

/** D171 — one card per kind of member, plus the plan limit, which dependents never use (D144). */
export function MemberStats({ counts, terms: t }: { counts: Counts; terms: ClientTerms }) {
  const card = (label: string, c: KindCounts, access: string) => (
    <StatCard label={`${label} ativos`} value={formatInteger(c.active)} hint={`${formatInteger(c.activated)} ${access} · ${formatInteger(c.all)} no total`} />
  );
  const company = t.kind === "company";
  return (
    <StatGrid columns={company ? 3 : 4}>
      {company ? card(t.Employees, sum(counts.student, counts.employee), "com acesso") : (
        <>
          {card(t.Students, counts.student, "com acesso")}
          {card(t.Employees, counts.employee, "com acesso")}
        </>
      )}
      <Link href="/instituicao/dependentes" className="grid rounded-card text-foreground no-underline transition-shadow hover:shadow-md">
        {card("Dependentes", counts.dependent, "com login próprio")}
      </Link>
      <StatCard
        label="Limite do plano"
        value={`${formatInteger(counts.schoolActive)} / ${formatInteger(counts.memberLimit)}`}
        hint={
          <div className="flex w-full flex-col gap-1.5">
            <Meter label={`Membros ativos da ${t.org}`} value={counts.schoolActive} max={counts.memberLimit} tone={counts.schoolActive >= counts.memberLimit * 0.9 ? "warning" : "brand"} />
            Dependentes não contam no limite
          </div>
        }
      />
    </StatGrid>
  );
}

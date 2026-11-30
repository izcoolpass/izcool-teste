import { MessageSquareHeart } from "lucide-react";
import { periodPhrase, type NetworkPeriod } from "@/modules/tenancy";
import { Card, CardHeader } from "@/shared/ui/card";
import { EmptyState } from "@/shared/ui/feedback";
import { formatInteger } from "@/shared/ui/format";
import { StatCard, StatGrid } from "@/shared/ui/stats";
import type { NpsRow } from "../application/ports";
import { MIN_NPS_ANSWERS } from "../domain/nps";

function TooFew() {
  return (
    <EmptyState
      icon={<MessageSquareHeart />}
      title="Poucas respostas ainda"
      reason={`A nota aparece quando há pelo menos ${MIN_NPS_ANSWERS} respostas no período. Nunca mostramos quem respondeu.`}
    />
  );
}

const sign = (score: number) => (score > 0 ? `+${score}` : String(score));

/**
 * D152. `own` is a store reading itself (one number); otherwise a list per store (a school's stores, or the stores of
 * the platform for the super admin). Only stores with enough answers are in `rows`.
 */
export function NpsBlock({ rows, period, own }: { rows: readonly NpsRow[]; period: NetworkPeriod; own: boolean }) {
  const span = periodPhrase(period);
  const first = rows[0];
  return (
    <section aria-labelledby="stats-nps" className="flex flex-col gap-3">
      <h2 id="stats-nps" className="text-title-md">NPS ({span})</h2>
      {own && first ? (
        <StatGrid columns={3}>
          <StatCard label="NPS da loja" value={sign(first.score)} icon={<MessageSquareHeart />} hint={`${formatInteger(first.answers)} respostas · de -100 a 100`} />
        </StatGrid>
      ) : rows.length === 0 ? (
        <TooFew />
      ) : (
        <Card>
          <CardHeader title="NPS por loja" description="Quem indicaria menos quem não indicaria, de -100 a 100." />
          <ol className="flex flex-col gap-2">
            {rows.map((r) => (
              <li key={r.id} className="flex items-baseline justify-between gap-3 text-body-md">
                <span className="min-w-0 font-semibold">{r.name}</span>
                <span className="tabular shrink-0">
                  <span className="font-semibold">{sign(r.score)}</span>
                  <span className="text-muted-foreground"> · {formatInteger(r.answers)} respostas</span>
                </span>
              </li>
            ))}
          </ol>
        </Card>
      )}
    </section>
  );
}

import { PiggyBank } from "lucide-react";
import { formatBrl } from "@/shared/domain/money";
import { Card, CardHeader } from "@/shared/ui/card";
import { formatDate } from "@/shared/ui/format";
import { usesLabel, type MemberUsage } from "../domain/usage";

/** "Uso e economia" of one person (D105 rules): approved uses only. Staff see numbers, not the list of uses. */
export function MemberUsageCard({ usage }: { usage: MemberUsage }) {
  return (
    <Card aria-labelledby="uso-economia">
      <CardHeader id="uso-economia" title="Uso e economia" description="Só os usos que valeram; os cancelados não entram na conta." />
      <dl className="grid gap-3 text-body-md sm:grid-cols-3">
        <div>
          <dt className="text-muted-foreground">Usos</dt>
          <dd className="font-semibold">{usesLabel(usage.uses)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Economia somada</dt>
          <dd className="tabular flex items-center gap-1.5 font-semibold"><PiggyBank aria-hidden className="size-4" />{formatBrl(usage.savedCents)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Último uso</dt>
          <dd className="font-semibold">{usage.lastUseAt ? formatDate(usage.lastUseAt) : "—"}</dd>
        </div>
      </dl>
    </Card>
  );
}

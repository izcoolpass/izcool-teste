import { Users } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { Card, CardHeader } from "@/shared/ui/card";
import { formatDate } from "@/shared/ui/format";
import { relationshipText } from "../domain/dependent";
import type { HolderDependents } from "../infrastructure/dependent-detail-queries";
import { DependentStatusBadge } from "./dependent-status-badge";

/** D144 — the dependents of one holder, each linking to its own detail page. Hidden when the feature is off and there are none. */
export function HolderDependentsCard({ data }: { data: HolderDependents }) {
  if (!data.enabled && data.items.length === 0) return null;
  return (
    <Card aria-labelledby="dependentes-titular">
      <CardHeader id="dependentes-titular" title="Dependentes" />
      {data.items.length === 0 ? (
        <p className="flex items-center gap-2 text-body-md text-muted-foreground"><Users aria-hidden className="size-4" />Nenhum dependente pedido ainda.</p>
      ) : (
        <ul aria-label="Dependentes deste cadastro" className="flex flex-col divide-y divide-border">
          {data.items.map((d) => (
            <li key={d.memberId} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 flex-col">
                <Link href={`/instituicao/dependentes/${d.memberId}` as Route} className="inline-flex min-h-11 items-center font-semibold text-brand-text underline-offset-4 hover:underline">{d.fullName}</Link>
                <span className="text-label-sm text-muted-foreground">{relationshipText(d.relationship, d.relationshipNote)} · {d.status === "approved" ? "desde" : "pedido em"} {formatDate(d.since)}</span>
              </div>
              <DependentStatusBadge status={d.status} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

import { AlertTriangle, Building2, UserCog, Users } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { Card, CardHeader } from "@/shared/ui/card";
import { formatInteger, formatPercent } from "@/shared/ui/format";
import { StatCard, StatGrid } from "@/shared/ui/stats";
import type { NetworkHealth } from "../application/read-models";
import { unitAlerts } from "../domain/network-health";
import { invitesText } from "./network-overview-cells";
import { UnitAlertList } from "./network-attention";
import { SchoolStatusBadge } from "./school-status-dialog";

/** D181 - the four numbers at the top of a network's page, for the super admin. */
export function NetworkStats({ health, admins, pendingInvites }: { health: NetworkHealth; admins: number; pendingInvites: number }) {
  const used = health.memberLimit > 0 ? formatPercent(health.members / health.memberLimit) : "sem limite";
  return (
    <StatGrid>
      <StatCard label="Membros ativos" icon={<Users />} value={`${formatInteger(health.members)} de ${formatInteger(health.memberLimit)}`} hint={`${used} do limite das unidades`} />
      <StatCard label="Unidades" icon={<Building2 />} value={formatInteger(health.units.filter((u) => u.status !== "cancelled").length)} />
      <StatCard label="Com problema" icon={<AlertTriangle />} value={formatInteger(health.problemUnits)} hint="Unidades suspensas ou com alerta" />
      <StatCard label="Administradores" icon={<UserCog />} value={formatInteger(admins)} {...(pendingInvites > 0 ? { hint: invitesText(pendingInvites) } : {})} />
    </StatGrid>
  );
}

/** D181 - each unit with its active cards against the limit, its alerts (icon + text) and its status. */
export function NetworkUnitsCard({ units }: { units: NetworkHealth["units"] }) {
  return (
    <Card aria-labelledby="unidades">
      <CardHeader id="unidades" title="Unidades" description="Para ligar ou desligar uma instituição desta rede, use o campo Rede ao cadastrar ou editar a instituição." />
      {units.length === 0 ? (
        <p className="mt-3 text-body-md text-muted-foreground">Nenhuma instituição nesta rede ainda.</p>
      ) : (
        <ul className="mt-3 flex flex-col divide-y divide-border">
          {units.map((u) => (
            <li key={u.id} className="flex flex-col gap-2 py-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <Link href={`/admin/instituicoes/${u.id}` as Route} className="font-semibold text-foreground no-underline hover:underline">
                  {u.name}
                </Link>
                <span className="flex flex-wrap items-center gap-3">
                  <span className="tabular text-body-md text-muted-foreground">{formatInteger(u.members)} de {formatInteger(u.memberLimit)} membros</span>
                  <SchoolStatusBadge status={u.status} />
                </span>
              </div>
              {u.status !== "cancelled" ? <UnitAlertList alerts={unitAlerts(u)} /> : null}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

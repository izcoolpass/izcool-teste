import type { Route } from "next";
import { Pencil } from "lucide-react";
import { dependentsEnabledOf } from "@/modules/dependents";
import type { SchoolDetail } from "@/modules/tenancy";
import { CLIENT_KIND_LABEL, clientTerms } from "@/shared/domain/client-terms";
import { formatBrPhone } from "@/shared/domain/phone";
import { ButtonLink } from "@/shared/ui/button-link";
import { Card, CardHeader } from "@/shared/ui/card";
import { formatDate, formatInteger } from "@/shared/ui/format";
import { Meter } from "@/shared/ui/stats";
import { SchoolTeam } from "./_team";

function Facts({ school, dependents }: { school: SchoolDetail; dependents: boolean }) {
  const t = clientTerms(school.kind);
  const rows: Array<[string, string]> = [
    ["Tipo de cliente", CLIENT_KIND_LABEL[school.kind]],
    ["Identificador", school.slug],
    ["Prefixo da carteirinha", school.prefix],
    ["Plano", school.planName],
    ["Dependentes", dependents ? "Liberados" : "Desligados"],
    ["Rede", school.networkName ?? "Independente"],
    ["Cidade", school.city ? `${school.city}${school.state ? `, ${school.state}` : ""}` : "—"],
    [`WhatsApp da ${t.staff}`, school.whatsapp ? formatBrPhone(school.whatsapp) : "—"],
    ["Cadastrada em", formatDate(school.createdAt)],
  ];
  return (
    <dl className="grid gap-3 text-body-md sm:grid-cols-2">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="font-semibold">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** D168, tab "Geral": the plan's use, the institution's data and the people in charge. */
export async function SchoolGeneral({ accountId, school }: { accountId: string; school: SchoolDetail }) {
  const dependents = await dependentsEnabledOf({ accountId }, school.id);
  return (
    <>
      <Card aria-labelledby="membros">
        <CardHeader id="membros" title="Membros" description={`${formatInteger(school.members)} de ${formatInteger(school.memberLimit)} · ${formatInteger(school.activated)} já ativaram a conta`} />
        <div className="mt-3">
          <Meter label="Membros da instituição" value={school.members} max={school.memberLimit} tone={school.members >= school.memberLimit * 0.9 ? "warning" : "brand"} />
        </div>
      </Card>
      <Card aria-labelledby="dados">
        <CardHeader
          id="dados"
          title="Dados da instituição"
          action={
            <ButtonLink href={`/admin/instituicoes/${school.id}/editar` as Route} variant="secondary" size="sm">
              <Pencil aria-hidden />
              Editar dados
            </ButtonLink>
          }
        />
        <div className="mt-4">
          <Facts school={school} dependents={dependents} />
        </div>
      </Card>
      <SchoolTeam accountId={accountId} school={school} />
    </>
  );
}

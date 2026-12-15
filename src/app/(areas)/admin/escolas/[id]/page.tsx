import type { Metadata, Route } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { BarChart3, Pencil } from "lucide-react";
import { dependentsEnabledOf } from "@/modules/dependents";
import { SchoolPushCapForm, schoolPushControl, viewerOf } from "@/modules/notifications";
import { requireActor, SubmitForm } from "@/modules/identity";
import { AddManagerDialog, CoordinatorEmailDialog, INVITE_LABEL, inviteStatuses, schoolDetail, schoolEditStore, SchoolStatusBadge, SchoolStatusDialog, type SchoolDetail } from "@/modules/tenancy";
import { CLIENT_KIND_LABEL, clientTerms } from "@/shared/domain/client-terms";
import { formatBrPhone } from "@/shared/domain/phone";
import { Alert } from "@/shared/ui/alert";
import { Badge } from "@/shared/ui/badge";
import { ButtonLink } from "@/shared/ui/button-link";
import { ChangeHistoryCard } from "@/shared/ui/change-history";
import { Card, CardHeader } from "@/shared/ui/card";
import { formatDate, formatInteger } from "@/shared/ui/format";
import { BackLink, PageHeader } from "@/shared/ui/navigation";
import { Meter } from "@/shared/ui/stats";
import { saveSchoolPushCapAction } from "./push-actions";
import { addManagerAction, changeSchoolStatusAction, correctCoordinatorEmailAction, resendInviteAction } from "../../actions";
import { AdminSchoolDependents } from "./_dependents";
import { AdminMemberList } from "./_member-list";

export const metadata: Metadata = { title: "Instituição" };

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

export default async function SchoolDetailPage({ params, searchParams }: PageProps<"/admin/escolas/[id]">) {
  const actor = await requireActor("admin");
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const school = await schoolDetail({ accountId: actor.accountId }, id.data);
  if (!school) notFound();
  const [history, dependents] = await Promise.all([schoolEditStore.history({ accountId: actor.accountId }, school.id), dependentsEnabledOf({ accountId: actor.accountId }, school.id)]);
  const pushControl = await schoolPushControl(viewerOf(actor), school.id);
  const invites = new Map((await inviteStatuses(school.staff.map((s) => s.accountId))).map((i) => [i.accountId, i]));
  const query = await searchParams;
  const justCreated = query.criada === "1";
  const t = clientTerms(school.kind);

  return (
    <div className="flex flex-col gap-6">
      <BackLink href="/admin/escolas">Instituições</BackLink>
      <PageHeader
        title={school.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge icon={null}>{CLIENT_KIND_LABEL[school.kind]}</Badge>
            <SchoolStatusBadge status={school.status} />
          </span>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <ButtonLink href={`/admin/estatisticas?escola=${school.id}` as Route} variant="secondary">
              <BarChart3 aria-hidden />
              Ver estatísticas
            </ButtonLink>
            <SchoolStatusDialog schoolId={school.id} schoolName={school.name} status={school.status} action={changeSchoolStatusAction} />
          </div>
        }
      />
      {justCreated ? (
        <Alert tone="success" title="Instituição cadastrada">
          O convite {t.ofAdmin} foi para a fila de envio. Acompanhe a entrega abaixo.
        </Alert>
      ) : null}
      <Card aria-labelledby="membros">
        <CardHeader id="membros" title="Membros" description={`${formatInteger(school.members)} de ${formatInteger(school.memberLimit)} · ${formatInteger(school.activated)} já ativaram a conta`} />
        <div className="mt-3">
          <Meter label="Membros da instituição" value={school.members} max={school.memberLimit} tone={school.members >= school.memberLimit * 0.9 ? "warning" : "brand"} />
        </div>
      </Card>
      <AdminMemberList accountId={actor.accountId} schoolId={school.id} searchParams={query} />
      <AdminSchoolDependents accountId={actor.accountId} schoolId={school.id} />
      <Card aria-labelledby="dados">
        <CardHeader
          id="dados"
          title="Dados da instituição"
          action={
            <ButtonLink href={`/admin/escolas/${school.id}/editar` as Route} variant="secondary" size="sm">
              <Pencil aria-hidden />
              Editar dados
            </ButtonLink>
          }
        />
        <div className="mt-4">
          <Facts school={school} dependents={dependents} />
        </div>
      </Card>
      {pushControl ? <SchoolPushCapForm schoolId={school.id} control={pushControl} action={saveSchoolPushCapAction} /> : null}
      <ChangeHistoryCard entries={history} empty="Nenhuma alteração de dados ou de situação depois do cadastro." />
      <Card aria-labelledby="equipe">
        <CardHeader id="equipe" title={t.kind === "company" ? t.Staff : `${t.Admin} e ${t.staff}`} description="O convite vai sempre para o e-mail da pessoa; o link nunca aparece aqui." action={<AddManagerDialog scope="school" scopeId={school.id} title={t.kind === "company" ? "Adicionar gestor de RH" : "Adicionar coordenação"} action={addManagerAction} />} />
        <ul className="mt-3 flex flex-col divide-y divide-border">
          {school.staff.map((m) => {
            const invite = m.accountStatus === "invited" ? invites.get(m.accountId) : undefined;
            return (
              <li key={m.accountId} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="font-semibold">{m.fullName}</p>
                  <p className="truncate text-body-md text-muted-foreground">
                    {m.email} · {m.role === "school_admin" ? t.Admin : t.Staff}
                  </p>
                  {invite?.lastError ? <p className="text-label-sm font-normal text-denied">{invite.lastError}</p> : null}
                </div>
                <div className="flex items-center gap-2">
                  {m.accountStatus === "active" ? <Badge tone="success">Conta ativa</Badge> : null}
                  {m.accountStatus === "suspended" ? <Badge tone="danger">Conta suspensa</Badge> : null}
                  {m.accountStatus === "invited" ? <Badge tone={invite ? INVITE_LABEL[invite.status].tone : "warning"}>{invite ? INVITE_LABEL[invite.status].text : "Convite pendente"}</Badge> : null}
                  {m.accountStatus === "invited" && m.role === "school_admin" ? (
                    <>
                      <CoordinatorEmailDialog schoolId={school.id} accountId={m.accountId} fullName={m.fullName} email={m.email} action={correctCoordinatorEmailAction} />
                      <SubmitForm action={resendInviteAction} fields={{ schoolId: school.id, accountId: m.accountId }} label="Reenviar convite" variant="secondary" size="sm" block={false} successMessage="Convite colocado na fila de envio." />
                    </>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}

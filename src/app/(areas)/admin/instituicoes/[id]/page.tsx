import type { Metadata, Route } from "next";
import { notFound } from "next/navigation";
import { BarChart3 } from "lucide-react";
import { z } from "zod";
import { requireActor } from "@/modules/identity";
import { schoolDetail, schoolEditStore, SchoolStatusBadge, SchoolStatusDialog } from "@/modules/tenancy";
import { CLIENT_KIND_LABEL, clientTerms } from "@/shared/domain/client-terms";
import { Alert } from "@/shared/ui/alert";
import { Badge } from "@/shared/ui/badge";
import { ButtonLink } from "@/shared/ui/button-link";
import { ChangeHistoryCard } from "@/shared/ui/change-history";
import { LinkTabs } from "@/shared/ui/link-tabs";
import { BackLink, PageHeader } from "@/shared/ui/navigation";
import { changeSchoolStatusAction } from "../../actions";
import { AdminSchoolDependents } from "./_dependents";
import { SchoolGeneral } from "./_general";
import { AdminMemberList } from "./_member-list";
import { SchoolPush } from "./_push";

export const metadata: Metadata = { title: "Instituição" };

const TABS = [
  { id: "geral", label: "Geral" },
  { id: "contas", label: "Contas" },
  { id: "acoes", label: "Ações" },
  { id: "notificacoes", label: "Notificações" },
  { id: "alteracoes", label: "Alterações" },
] as const;

/** D168 — one institution in five tabs (`?aba=`); only the open tab's data is read. */
export default async function SchoolDetailPage({ params, searchParams }: PageProps<"/admin/instituicoes/[id]">) {
  const actor = await requireActor("admin");
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const school = await schoolDetail({ accountId: actor.accountId }, id.data);
  if (!school) notFound();
  const viewer = { accountId: actor.accountId };
  const query = await searchParams;
  const tab = TABS.find((x) => x.id === query.aba)?.id ?? "geral";
  const t = clientTerms(school.kind);

  return (
    <div className="flex flex-col gap-6">
      <BackLink href="/admin/instituicoes">Instituições</BackLink>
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
      {query.criada === "1" ? (
        <Alert tone="success" title="Instituição cadastrada">
          O convite {t.ofAdmin} foi para a fila de envio. Acompanhe a entrega abaixo.
        </Alert>
      ) : null}
      <LinkTabs label="Partes da instituição" active={tab} tabs={TABS.map((x) => ({ ...x, href: `/admin/instituicoes/${school.id}?aba=${x.id}` }))} />
      {tab === "geral" ? <SchoolGeneral accountId={actor.accountId} school={school} /> : null}
      {tab === "contas" ? <AdminMemberList accountId={actor.accountId} schoolId={school.id} searchParams={query} /> : null}
      {tab === "acoes" ? <AdminSchoolDependents accountId={actor.accountId} schoolId={school.id} /> : null}
      {tab === "notificacoes" ? <SchoolPush actor={actor} schoolId={school.id} /> : null}
      {tab === "alteracoes" ? <ChangeHistoryCard entries={await schoolEditStore.history(viewer, school.id)} empty="Nenhuma alteração de dados ou de situação depois do cadastro." /> : null}
    </div>
  );
}

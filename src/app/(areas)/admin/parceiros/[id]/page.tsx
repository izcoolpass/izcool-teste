import { BarChart3, CirclePause, Pencil } from "lucide-react";
import type { Metadata, Route } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { offlineCounterEnabled } from "@/modules/counter";
import { requireActor } from "@/modules/identity";
import { PARTNER_ADMIN_TARGETS, PARTNER_STATUS_LABEL, partnerAdminDetail, partnerEditStore, type PartnerAdminDetail, type PartnerStatus } from "@/modules/partners";
import { PendingInvitations, pendingRoleInvitations, StoreOwnersCard, storeOwners } from "@/modules/tenancy";
import { formatBrl } from "@/shared/domain/money";
import { formatCnpj } from "@/shared/domain/cnpj";
import { formatBrPhone } from "@/shared/domain/phone";
import { Badge, type BadgeTone } from "@/shared/ui/badge";
import { ButtonLink } from "@/shared/ui/button-link";
import { ChangeHistoryCard } from "@/shared/ui/change-history";
import { Card, CardHeader } from "@/shared/ui/card";
import { formatDate, formatInteger } from "@/shared/ui/format";
import { BackLink, PageHeader } from "@/shared/ui/navigation";
import { StatusReasonDialog } from "@/shared/ui/status-reason-dialog";
import { addManagerAction, changePartnerStatusAction, resendRoleInvitationAction, revokeInviteAction } from "../../actions";
import { OfflineCounterToggle } from "./offline-toggle";

export const metadata: Metadata = { title: "Loja" };

const TONE: Record<PartnerStatus, BadgeTone> = { pending: "info", active: "success", paused: "warning", blocked: "danger" };

function Facts({ partner }: { partner: PartnerAdminDetail }) {
  const rows: Array<[string, string]> = [
    ["Nome da loja", partner.tradeName],
    ["Razão social", partner.legalName ?? "—"],
    ["CNPJ", partner.cnpj ? formatCnpj(partner.cnpj) : "—"],
    ["Categoria", partner.categoryName],
    ["Telefone", partner.phone ? formatBrPhone(partner.phone) : "—"],
    ["WhatsApp", partner.whatsapp ? formatBrPhone(partner.whatsapp) : "—"],
    ["Instagram", partner.instagram ? `@${partner.instagram}` : "—"],
    ["Site", partner.website ?? "—"],
    ["Ticket médio", partner.avgTicket ? formatBrl(Math.round(Number(partner.avgTicket) * 100)) : "—"],
    ["Instituições com parceria ativa", formatInteger(partner.schools)],
    ["Validações (30 dias)", formatInteger(partner.redemptions30d)],
    ["Cadastrada em", formatDate(partner.createdAt)],
  ];
  return (
    <dl className="grid gap-3 text-body-md sm:grid-cols-2">
      {rows.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="break-words font-semibold">{v}</dd>
        </div>
      ))}
      {partner.description ? (
        <div className="sm:col-span-2">
          <dt className="text-muted-foreground">Descrição</dt>
          <dd className="whitespace-pre-line">{partner.description}</dd>
        </div>
      ) : null}
    </dl>
  );
}

/** D133 — one store for the platform admin: the facts, the status, the edit and the "Alterações" history. */
export default async function AdminPartnerPage({ params }: PageProps<"/admin/parceiros/[id]">) {
  const actor = await requireActor("admin");
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const viewer = { accountId: actor.accountId };
  const partner = await partnerAdminDetail(viewer, id.data);
  if (!partner) notFound();
  const offlineEnabled = (await offlineCounterEnabled(viewer, partner.id)) ?? false;
  const [history, owners, pending] = await Promise.all([partnerEditStore.history(viewer, partner.id), storeOwners(viewer, partner.id), pendingRoleInvitations(viewer, "partner", partner.id)]);

  return (
    <div className="flex flex-col gap-6">
      <BackLink href="/admin/parceiros">Parceiros</BackLink>
      <PageHeader
        title={partner.tradeName}
        description={<Badge tone={TONE[partner.status]}>{PARTNER_STATUS_LABEL[partner.status]}</Badge>}
        actions={
          <div className="flex flex-wrap gap-2">
            <ButtonLink href={`/admin/estatisticas?loja=${partner.id}` as Route} variant="secondary">
              <BarChart3 aria-hidden />
              Ver estatísticas
            </ButtonLink>
            <StatusReasonDialog
              triggerLabel="Alterar situação"
              title="Alterar situação da loja"
              description={partner.tradeName}
              icon={<CirclePause />}
              statuses={PARTNER_ADMIN_TARGETS[partner.status].map((s) => ({ value: s, label: PARTNER_STATUS_LABEL[s] }))}
              fields={{ partnerId: partner.id }}
              action={changePartnerStatusAction}
              successMessage="Situação da loja atualizada."
            />
          </div>
        }
      />
      <Card aria-labelledby="dados">
        <CardHeader
          id="dados"
          title="Dados da loja"
          action={
            <ButtonLink href={`/admin/parceiros/${partner.id}/editar` as Route} variant="secondary" size="sm">
              <Pencil aria-hidden />
              Editar dados
            </ButtonLink>
          }
        />
        <Facts partner={partner} />
      </Card>
      <StoreOwnersCard partnerId={partner.id} owners={owners} action={addManagerAction} cancel={revokeInviteAction}>
        <PendingInvitations scope="partner" scopeId={partner.id} invitations={pending} resend={resendRoleInvitationAction} cancel={revokeInviteAction} />
      </StoreOwnersCard>
      <OfflineCounterToggle partnerId={partner.id} enabled={offlineEnabled} />
      <ChangeHistoryCard entries={history} empty="Nenhuma alteração de dados ou de situação depois do cadastro." />
    </div>
  );
}

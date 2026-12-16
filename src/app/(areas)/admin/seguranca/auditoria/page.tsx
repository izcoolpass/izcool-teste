import type { Metadata, Route } from "next";
import { requireActor } from "@/modules/identity";
import { AuditChainCard, AuditChainCheckButton, auditQuery, lastAuditChainStatus, listAuditLogs, securityReads } from "@/modules/security";
import { log } from "@/shared/infrastructure/logger";
import type { SearchParams } from "@/shared/kernel/search-params";
import { Alert } from "@/shared/ui/alert";
import { ButtonLink } from "@/shared/ui/button-link";
import { PageHeader } from "@/shared/ui/navigation";
import { isSuperAdmin } from "../../_filters/viewer";
import { checkAuditChainAction } from "./actions";
import { AuditFiltersForm } from "./_components/audit-filters";
import { AuditList } from "./_components/audit-list";

export const metadata: Metadata = { title: "Auditoria" };

/** D118 — the audit chain by account, school, store, action and period. Read-only, super admin only. */
export default async function AuditPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requireActor("admin");
  const viewer = { accountId: actor.accountId, isSuperAdmin: isSuperAdmin(actor) };
  const [result, chain] = await Promise.all([
    listAuditLogs(securityReads, viewer, await searchParams),
    // The chain check is extra: if it fails the list still renders, with a "not verified" notice.
    lastAuditChainStatus(viewer).catch((error: unknown) => {
      log.error("audit chain check unavailable", {}, error);
      return null;
    }),
  ]);
  if (!result.success) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Auditoria" />
        <Alert tone="danger" title="Só o super admin vê esta tela">
          {result.error.message}
        </Alert>
      </div>
    );
  }
  const { filters, rows, options, nextCursor } = result.data;
  const more = `/admin/seguranca/auditoria${auditQuery(filters, nextCursor)}` as Route;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader refresh title="Auditoria" description="Quem mudou o quê, quando e por quê. Os dados pessoais já estão mascarados e nada aqui pode ser editado." />
      <AuditChainCard status={chain?.success ? chain.data : null} action={<AuditChainCheckButton action={checkAuditChainAction} />} />
      <AuditFiltersForm filters={filters} options={options} />
      <AuditList rows={rows} />
      {nextCursor ? (
        <div className="flex justify-center">
          <ButtonLink href={more} variant="secondary">
            Próxima página
          </ButtonLink>
        </div>
      ) : null}
    </div>
  );
}

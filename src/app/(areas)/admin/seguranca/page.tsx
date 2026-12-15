import type { Metadata, Route } from "next";
import { requireActor } from "@/modules/identity";
import { listSecurityEvents, securityQuery, securityReads } from "@/modules/security";
import { Alert } from "@/shared/ui/alert";
import { ButtonLink } from "@/shared/ui/button-link";
import { PageHeader } from "@/shared/ui/navigation";
import type { SearchParams } from "@/shared/kernel/search-params";
import { isSuperAdmin } from "../_filters/viewer";
import { EventsTable } from "./_components/events-table";
import { SecurityFiltersForm } from "./_components/security-filters";

export const metadata: Metadata = { title: "Segurança" };

/** D118 — security events and server errors, newest first, 50 per page (keyset; "Próxima página" replaces the list), filters in the URL. */
export default async function SecurityEventsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requireActor("admin");
  const result = await listSecurityEvents(securityReads, { accountId: actor.accountId, isSuperAdmin: isSuperAdmin(actor) }, await searchParams);
  if (!result.success) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Segurança" />
        <Alert tone="danger" title="Só o super admin vê esta tela">
          {result.error.message}
        </Alert>
      </div>
    );
  }
  const { filters, rows, options, nextCursor } = result.data;
  const more = `/admin/seguranca${securityQuery(filters, nextCursor)}` as Route;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader refresh title="Segurança" description="Erros do servidor, acessos negados e alertas. O código que a pessoa viu na tela de erro encontra o evento aqui." />
      <SecurityFiltersForm filters={filters} options={options} />
      <EventsTable rows={rows} />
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

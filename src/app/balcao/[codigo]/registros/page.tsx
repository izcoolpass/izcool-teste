import type { Metadata, Route } from "next";
import { notFound, redirect } from "next/navigation";
import { linkPath, RecentList, recentUses } from "@/modules/counter";
import { serverEnv } from "@/shared/infrastructure/env";
import { Alert } from "@/shared/ui/alert";
import { ButtonLink } from "@/shared/ui/button-link";
import { PageHeader } from "@/shared/ui/navigation";
import { cancelAction } from "../actions";
import { linkAttendant, linkSession } from "../session";

export const metadata: Metadata = { title: "Registros do balcão" };

/** D139 — the attendant's own registrations of the last 24 hours, with cancel (same screen as the owner's counter). */
export default async function LinkRecordsPage({ params }: PageProps<"/balcao/[codigo]/registros">) {
  const { codigo } = await params;
  const { deps, state, actor } = await linkSession(codigo);
  if (!state) notFound();
  // No live shift, or a device without anyone released on it: the counter's own page decides what to ask for.
  if (!actor || !state.enrolled || !(await linkAttendant(codigo))) redirect(linkPath(codigo) as Route);
  const uses = await recentUses(deps, actor);
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-8">
      <PageHeader title="Meus registros" description="Os usos que você registrou nas últimas 24 horas. Só quem registrou pode cancelar." />
      {uses.success ? (
        <RecentList uses={uses.data} cancelAction={cancelAction.bind(null, codigo)} defaultTimeZone={serverEnv().DEFAULT_TIME_ZONE} />
      ) : (
        <Alert tone="danger" title="Não foi possível carregar seus registros" action={<ButtonLink href={`/balcao/${codigo}/registros` as Route} variant="secondary">Tentar de novo</ButtonLink>}>
          Isto não quer dizer que você não tenha registros. Tente de novo em instantes.
        </Alert>
      )}
    </div>
  );
}

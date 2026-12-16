import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { counterActor, counterDeps, currentAttendant, PinPad, RecentList, recentUses } from "@/modules/counter";
import { requireActor } from "@/modules/identity";
import { serverEnv } from "@/shared/infrastructure/env";
import { Alert } from "@/shared/ui/alert";
import { ButtonLink } from "@/shared/ui/button-link";
import { PageHeader } from "@/shared/ui/navigation";
import { cancelAction, startShiftAction } from "../actions";

export const metadata: Metadata = { title: "Registros do balcão" };

/** US8.5 — the attendant's own registrations of the last 24 hours, with cancel. */
export default async function CounterRecordsPage() {
  const actor = counterActor(await requireActor("parceiro"));
  if (!actor.partnerId) notFound();
  const deps = counterDeps();
  if (!(await currentAttendant(deps, actor))) return <PinPad action={startShiftAction} />;
  const uses = await recentUses(deps, actor);
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-8">
      <PageHeader refresh title="Meus registros" description="Os usos que você registrou nas últimas 24 horas. Só quem registrou pode cancelar." />
      {uses.success ? (
        <RecentList uses={uses.data} cancelAction={cancelAction} defaultTimeZone={serverEnv().DEFAULT_TIME_ZONE} />
      ) : (
        <Alert
          tone="danger"
          title="Não foi possível carregar seus registros"
          action={<ButtonLink href="/parceiro/balcao/registros" variant="secondary">Tentar de novo</ButtonLink>}
        >
          Isto não quer dizer que você não tenha registros. Tente de novo em instantes.
        </Alert>
      )}
    </div>
  );
}

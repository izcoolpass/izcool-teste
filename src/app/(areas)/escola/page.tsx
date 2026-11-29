import type { Metadata } from "next";
import { Suspense } from "react";
import { requireActor, type Actor } from "@/modules/identity";
import { schoolPendingWork } from "@/modules/membership";
import { SchoolChecklist, SchoolNumbers, SchoolQueues, schoolHome, schoolOnboarding, settingsActor, type SchoolHomeFacts } from "@/modules/tenancy";
import { clientTerms, type ClientTerms } from "@/shared/domain/client-terms";
import { log } from "@/shared/infrastructure/logger";
import { Alert } from "@/shared/ui/alert";
import { Skeleton } from "@/shared/ui/feedback";
import { AreaHome } from "../../_shell/area-home";

export async function generateMetadata(): Promise<Metadata> {
  const actor = await requireActor("escola");
  return { title: `Painel da ${clientTerms(actor.profile.clientKind).org}` };
}

const Unavailable = ({ what }: { what: string }) => (
  <Alert tone="warning" title={`Não foi possível carregar ${what}`}>
    O restante do painel continua funcionando. Atualize a página em instantes.
  </Alert>
);

/** A failed read costs its own block only: the page and the other blocks still render. */
function orNull<T>(read: Promise<T>, what: string): Promise<T | null> {
  return read.catch((error: unknown) => {
    log.warn("school home block unavailable", { what }, error);
    return null;
  });
}

async function Checklist({ facts, isCoordinator, t }: { facts: Promise<SchoolHomeFacts | null>; isCoordinator: boolean; t: ClientTerms }) {
  const f = await facts;
  return f ? <SchoolChecklist onboarding={schoolOnboarding(f, { isCoordinator }, t)} terms={t} /> : null;
}

async function Queues({ actor, isCoordinator }: { actor: Actor; isCoordinator: boolean }) {
  const work = await orNull(schoolPendingWork(actor), "queues");
  if (!work) return <Unavailable what="as filas" />;
  return <SchoolQueues photos={work.photos} changeRequests={work.changeRequests} offersToReview={isCoordinator ? work.offersToReview : null} dependentRequests={work.dependentRequests} />;
}

async function Numbers({ facts, t }: { facts: Promise<SchoolHomeFacts | null>; t: ClientTerms }) {
  const f = await facts;
  return f ? <SchoolNumbers activeMembers={f.activeMembers} activated={f.activated} uses30d={f.uses30d} savings30d={f.savings30d} terms={t} /> : <Unavailable what={`os números da ${t.org}`} />;
}

const tiles = (count: number) => (
  <div aria-busy className="flex flex-col gap-3">
    <span className="sr-only">Carregando…</span>
    <Skeleton className="h-6 w-56" />
    <div className={count === 4 ? "grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4" : "grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"}>
      {Array.from({ length: count }, (_, i) => <Skeleton key={i} className="h-28 w-full rounded-card" />)}
    </div>
  </div>
);

/** The school's first screen: what is left to set up, what waits in the queues and how the card is being used. */
export default async function SchoolHome() {
  const actor = await requireActor("escola");
  const { isCoordinator } = settingsActor(actor);
  const t = clientTerms(actor.profile.clientKind);
  // One read feeds the checklist and the numbers; started here, awaited inside the boundaries.
  const facts = orNull(schoolHome(actor), "numbers");
  return (
    <AreaHome
      actor={actor}
      description="Acompanhe as filas que esperam por você e o uso da carteirinha."
      top={
        <>
          <Suspense fallback={<Skeleton className="h-64 w-full rounded-card" />}>
            <Checklist facts={facts} isCoordinator={isCoordinator} t={t} />
          </Suspense>
          <Suspense fallback={tiles(isCoordinator ? 3 : 2)}>
            <Queues actor={actor} isCoordinator={isCoordinator} />
          </Suspense>
          <Suspense fallback={tiles(4)}>
            <Numbers facts={facts} t={t} />
          </Suspense>
        </>
      }
    />
  );
}

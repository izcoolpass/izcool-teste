import { requireActor } from "@/modules/identity";
import { schoolPendingWork } from "@/modules/membership";
import { LinkTabs } from "@/shared/ui/link-tabs";

const count = (n: number) => (n > 0 ? ` (${n})` : "");

/** D171 — the same tabs on Moderação and its three queues. The counts are the menu's own read, cached per request. */
export async function ModerationTabs({ active }: { active: "moderacao" | "fotos" | "solicitacoes" | "dependentes" }) {
  const work = await schoolPendingWork(await requireActor("escola"));
  return (
    <LinkTabs
      label="Filas de moderação"
      active={active}
      tabs={[
        { id: "moderacao", label: "Visão geral", href: "/instituicao/moderacao" },
        { id: "fotos", label: `Fotos${count(work.photos)}`, href: "/instituicao/fotos" },
        { id: "solicitacoes", label: `Solicitações${count(work.changeRequests)}`, href: "/instituicao/solicitacoes" },
        { id: "dependentes", label: `Dependentes${count(work.dependentRequests)}`, href: "/instituicao/dependentes" },
      ]}
    />
  );
}

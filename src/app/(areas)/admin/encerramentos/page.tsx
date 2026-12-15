import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireActor } from "@/modules/identity";
import { ClosureList, listClosures, parseAccountListQuery, supportActor, supportDeps } from "@/modules/support";
import { PageHeader } from "@/shared/ui/navigation";

export const metadata: Metadata = { title: "Encerramentos" };

/** D163 — the account closure requests of people with a role (D161). Super admin only. */
export default async function ClosuresPage({ searchParams }: PageProps<"/admin/encerramentos">) {
  const actor = supportActor(await requireActor("admin"));
  const { pagina } = parseAccountListQuery(await searchParams);
  const result = await listClosures(supportDeps(), actor, pagina);
  if (!result.success) notFound();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader refresh title="Encerramentos" description="Pedidos de encerramento de contas com acesso de equipe. Responda em até 15 dias. Nada muda na conta até você concluir o pedido." />
      <ClosureList data={result.data} now={new Date()} />
    </div>
  );
}

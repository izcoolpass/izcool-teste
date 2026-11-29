import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { firstValues, historyDeps, storeHistory, StoreHistoryView, storeViewer } from "@/modules/history";
import { requireActor } from "@/modules/identity";
import { PageHeader } from "@/shared/ui/navigation";

export const metadata: Metadata = { title: "Histórico da loja" };

/** US9.2 — every use at this store's counters in a range, by school and attendant. No member name, CPF or photo. */
export default async function StoreHistoryPage({ searchParams }: PageProps<"/parceiro/historico">) {
  const actor = await requireActor("parceiro");
  const result = await storeHistory(historyDeps(), storeViewer(actor), firstValues(await searchParams));
  if (!result.success) notFound();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Histórico" description="Os descontos registrados no balcão da loja. A carteirinha identifica a pessoa; nome e CPF ficam com a instituição." />
      <StoreHistoryView {...result.data} />
    </div>
  );
}

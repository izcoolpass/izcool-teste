import type { Metadata, Route } from "next";
import { OwnStatisticsPage } from "../../../_shell/own-statistics-page";

export const metadata: Metadata = { title: "Estatísticas" };

/** Own numbers of the active profile's client (backlog item 3). */
export default async function Page({ searchParams }: PageProps<"/instituicao/estatisticas">) {
  return <OwnStatisticsPage area="escola" path={"/instituicao/estatisticas" as Route} searchParams={await searchParams} />;
}

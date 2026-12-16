import type { Metadata } from "next";
import { requireActor } from "@/modules/identity";
import { clientTerms } from "@/shared/domain/client-terms";
import { membersTitle } from "../_membros/copy";
import { MembersListPage } from "../_membros/list-page";

export async function generateMetadata(): Promise<Metadata> {
  return { title: membersTitle(clientTerms((await requireActor("escola")).profile.clientKind)) };
}

export default function Page({ searchParams }: PageProps<"/instituicao/membros">) {
  return <MembersListPage searchParams={searchParams} />;
}

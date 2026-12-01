import type { Metadata } from "next";
import { AccountPage } from "../../../../_shell/account-page";

export const metadata: Metadata = { title: "Minha conta" };

/** US2.5 — the person's own data, profiles and password, inside this area's shell. */
export default async function Page({ searchParams }: { searchParams: Promise<{ email?: string | string[] }> }) {
  return <AccountPage area="parceiro" emailOutcome={(await searchParams).email} />;
}

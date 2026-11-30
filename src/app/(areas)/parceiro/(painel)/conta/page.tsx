import type { Metadata } from "next";
import { AccountPage } from "../../../../_shell/account-page";
import { MfaAccountSection } from "../../../../_shell/mfa-account-section";

export const metadata: Metadata = { title: "Minha conta" };

/** US2.5 — the person's own data, profiles and password, inside this area's shell, with the optional second step (D154). */
export default async function Page({ searchParams }: { searchParams: Promise<{ email?: string | string[] }> }) {
  return <AccountPage area="parceiro" emailOutcome={(await searchParams).email} after={<MfaAccountSection area="parceiro" />} />;
}

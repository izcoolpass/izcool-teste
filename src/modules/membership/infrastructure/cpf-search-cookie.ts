import "server-only";
import { cookies } from "next/headers";
import { parseCpf } from "@/shared/domain/cpf";
import type { Keyring } from "@/shared/infrastructure/crypto/pii";
import { signValue, verifyValue } from "@/shared/infrastructure/crypto/signed-value";
import { serverEnv } from "@/shared/infrastructure/env";
import { secureCookies } from "@/shared/infrastructure/supabase/cookie-policy";
import { fail, ok, type Result } from "@/shared/kernel/result";

/**
 * A full CPF typed in the registry search never goes into the URL (INPUT-2, D98): the URL would
 * keep it in history, logs, `x-pathname` and `/login?next=`. The search box hands it to a server
 * action that parks it here — signed, HttpOnly, bound to the account, scoped to /instituicao and alive
 * for 10 minutes — and the list is opened with `?busca=cpf`. Server Components cannot delete
 * cookies, so "consumed" means: read only when the URL asks for it, overwritten by the next CPF
 * search, and gone after the TTL.
 */
export const CPF_SEARCH_COOKIE = "up_cpf_busca";
export const CPF_SEARCH_MARKER = "cpf";
const PURPOSE = "cpf_search";
export const CPF_SEARCH_TTL_SECONDS = 10 * 60;

export function sealCpfSearch(accountId: string, cpf: string, nowSeconds: number, ring: Keyring, kid: string): string {
  return signValue(`${accountId}|${cpf}|${nowSeconds + CPF_SEARCH_TTL_SECONDS}`, PURPOSE, ring, kid);
}

/** The parked CPF, only for the account that parked it and only before it expires. */
export function openCpfSearch(token: string | undefined, accountId: string, nowSeconds: number, ring: Keyring): string | null {
  const [owner, cpf, expires, extra] = verifyValue(token, PURPOSE, ring)?.split("|") ?? [];
  if (extra !== undefined || owner !== accountId || !cpf || !parseCpf(cpf)) return null;
  const until = Number(expires);
  return Number.isInteger(until) && nowSeconds < until ? cpf : null;
}

export async function stashCpfSearch(accountId: string, raw: string): Promise<Result<{ busca: typeof CPF_SEARCH_MARKER }>> {
  const cpf = parseCpf(raw);
  if (!cpf) return fail("VALIDATION_FAILED", { fields: { q: ["Informe um CPF válido."] } });
  const env = serverEnv();
  (await cookies()).set(CPF_SEARCH_COOKIE, sealCpfSearch(accountId, cpf, Math.floor(Date.now() / 1000), env.COOKIE_KEYS, env.COOKIE_ACTIVE_KID), {
    path: "/instituicao",
    httpOnly: true,
    sameSite: "strict",
    secure: secureCookies(env.NEXT_PUBLIC_SITE_URL),
    maxAge: CPF_SEARCH_TTL_SECONDS,
  });
  return ok({ busca: CPF_SEARCH_MARKER });
}

export async function readCpfSearch(accountId: string): Promise<string | null> {
  const token = (await cookies()).get(CPF_SEARCH_COOKIE)?.value;
  return openCpfSearch(token, accountId, Math.floor(Date.now() / 1000), serverEnv().COOKIE_KEYS);
}

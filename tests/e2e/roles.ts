import type { Page } from "@playwright/test";

/**
 * Seeded logins come from E2E_<ROLE>_EMAIL / E2E_<ROLE>_PASSWORD. auth.setup.ts signs each role in ONCE
 * and saves the session, because the login limit (8 per account and IP in 15 min) would otherwise stop
 * a full run halfway.
 */
export const ROLES = ["ADMIN", "NETWORK", "COORDINATOR", "STUDENT", "HOLDER"] as const;
export type Role = (typeof ROLES)[number];

export const credentials = (role: Role) => ({ email: process.env[`E2E_${role}_EMAIL`], password: process.env[`E2E_${role}_PASSWORD`] });
export const hasRole = (role: Role) => Boolean(credentials(role).email && credentials(role).password);
export const stateFile = (role: Role) => `playwright/.auth/${role.toLowerCase()}.json`;
/** For `test.use`: the saved session, or none when the role is not configured (its tests skip). */
export const sessionOf = (role: Role) => ({ storageState: hasRole(role) ? stateFile(role) : undefined });

export async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("E-mail ou CPF").fill(email);
  await page.getByLabel("Senha", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Entrar no Izcool pass" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

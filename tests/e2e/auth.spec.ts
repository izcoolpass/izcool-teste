import { expect, test, type Page } from "@playwright/test";

/**
 * Identity smoke flows against a seeded TEST environment (`npm run db:seed`). Credentials come from
 * the environment because the seed rotates passwords on every run:
 *   E2E_STUDENT_EMAIL / E2E_STUDENT_PASSWORD   — one card, lands on /carteirinha
 *   E2E_MULTI_EMAIL / E2E_MULTI_PASSWORD       — card at A + staff at B, must pick a profile
 */
const student = { email: process.env.E2E_STUDENT_EMAIL, password: process.env.E2E_STUDENT_PASSWORD };
const multi = { email: process.env.E2E_MULTI_EMAIL, password: process.env.E2E_MULTI_PASSWORD };

async function signIn(page: Page, email: string, password: string, next?: string) {
  await page.goto(next ? `/login?next=${encodeURIComponent(next)}` : "/login");
  await page.getByLabel("E-mail ou CPF").fill(email);
  await page.getByLabel("Senha", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Entrar no Izcool pass" }).click();
}

test("protected areas redirect anonymous visitors to login with `next`", async ({ page }) => {
  await page.goto("/instituicao");
  await expect(page).toHaveURL(/\/login\?next=%2Finstituicao/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Boas-vindas ao Izcool pass");
});

test("wrong credentials get one generic message", async ({ page }) => {
  await signIn(page, "ninguem@unipass.test", "senhaerrada123");
  await expect(page.getByRole("alert").filter({ hasText: "Não foi possível entrar" })).toContainText("E-mail, CPF ou senha incorretos.");
});

test("auth cookies are HttpOnly and the session reaches the student's card", async ({ page, context }) => {
  test.skip(!student.email || !student.password, "E2E_STUDENT_* not set");
  await signIn(page, student.email!, student.password!);
  await expect(page).toHaveURL(/\/carteirinha$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Carteirinha");
  await expect(page.getByText("Bruno Aluno").first()).toBeVisible();
  const authCookies = (await context.cookies()).filter((c) => /^sb-.+-auth-token/.test(c.name));
  expect(authCookies.length).toBeGreaterThan(0);
  for (const c of authCookies) {
    expect(c.httpOnly).toBe(true);
    expect(c.sameSite).toBe("Lax");
  }

  await page.goto("/instituicao");
  await expect(page).toHaveURL(/\/acesso-negado$/);
});

test("an account with two profiles picks one, and the choice is enforced", async ({ page }) => {
  test.skip(!multi.email || !multi.password, "E2E_MULTI_* not set");
  await signIn(page, multi.email!, multi.password!);
  await expect(page).toHaveURL(/\/escolher-perfil$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Como você quer entrar?");

  await page.getByRole("button", { name: /Secretaria/ }).click();
  await expect(page).toHaveURL(/\/instituicao$/);
  await page.goto("/carteirinha");
  await expect(page).toHaveURL(/\/acesso-negado$/);

  await page.goto("/escolher-perfil");
  await page.getByRole("button", { name: /Carteirinha de aluno/ }).click();
  await expect(page).toHaveURL(/\/carteirinha$/);

  // The member shell keeps "Sair" inside the account menu, and it asks before signing out.
  await page.getByRole("button", { name: "Abrir menu" }).click();
  await page.getByRole("button", { name: "Sair" }).first().click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Sair" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/carteirinha");
  await expect(page).toHaveURL(/\/login\?next=/);
});

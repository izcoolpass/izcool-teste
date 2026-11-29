import { expect, test, type Page } from "@playwright/test";

/**
 * Super admin + network smoke flows against a seeded TEST environment (`npm run db:seed`).
 * Creates a real school named "Colégio E2E …" in the test database on every run.
 *   E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD, E2E_NETWORK_EMAIL / E2E_NETWORK_PASSWORD,
 *   E2E_COORDINATOR_EMAIL / E2E_COORDINATOR_PASSWORD
 */
const admin = { email: process.env.E2E_ADMIN_EMAIL, password: process.env.E2E_ADMIN_PASSWORD };
const network = { email: process.env.E2E_NETWORK_EMAIL, password: process.env.E2E_NETWORK_PASSWORD };
const coordinator = { email: process.env.E2E_COORDINATOR_EMAIL, password: process.env.E2E_COORDINATOR_PASSWORD };

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("E-mail ou CPF").fill(email);
  await page.getByLabel("Senha", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Entrar no Izcool pass" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

test("super admin creates a school with its coordinator, then activates it", async ({ page }) => {
  test.skip(!admin.email || !admin.password, "E2E_ADMIN_* not set");
  const tag = Date.now().toString(36).slice(-5);
  const name = `Colégio E2E ${tag}`;

  await signIn(page, admin.email!, admin.password!);
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Visão geral");

  await page.getByRole("link", { name: "Cadastrar instituição" }).first().click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Nova instituição");
  await page.getByLabel("Nome", { exact: true }).fill(name);
  await expect(page.getByLabel("Identificador")).toHaveValue(`colegio-e2e-${tag}`);
  await page.getByLabel("Prefixo do código da carteirinha").fill(`E${tag.toUpperCase()}`.slice(0, 6));
  await page.getByLabel("Nome completo").fill("Coordenadora E2E");
  await page.getByLabel("E-mail").fill(`coord-${tag}@example.com`);
  await page.getByRole("button", { name: "Cadastrar instituição e convidar o responsável" }).click();

  await expect(page).toHaveURL(/\/admin\/escolas\/[0-9a-f-]{36}\?criada=1$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
  await expect(page.getByText("Em teste")).toBeVisible();
  await expect(page.getByText(`coord-${tag}@example.com`)).toBeVisible();

  await page.getByRole("button", { name: "Alterar situação" }).click();
  await page.getByLabel("Motivo — fica no histórico de auditoria").fill("Contrato assinado no teste E2E");
  await page.getByRole("button", { name: "Confirmar" }).click();
  await expect(page.getByText("Situação da instituição atualizada.")).toBeVisible();
  await expect(page.getByText("Ativa", { exact: true })).toBeVisible();

  await page.goto(`/admin/escolas?q=${encodeURIComponent(name)}`);
  await expect(page.getByRole("link", { name }).locator("visible=true").first()).toBeVisible();
});

test("duplicate identifiers come back as field errors", async ({ page }) => {
  test.skip(!admin.email || !admin.password, "E2E_ADMIN_* not set");
  await signIn(page, admin.email!, admin.password!);
  await page.goto("/admin/escolas/nova");
  await page.getByLabel("Nome", { exact: true }).fill("Colégio Demo A");
  await page.getByLabel("Identificador").fill("escola-demo-a");
  await page.getByLabel("Prefixo do código da carteirinha").fill("DEMOA");
  await page.getByLabel("Nome completo").fill("Pessoa Qualquer");
  await page.getByLabel("E-mail").fill("pessoa@example.com");
  await page.getByRole("button", { name: "Cadastrar instituição e convidar o responsável" }).click();
  await expect(page.getByText("Este identificador já é usado por outra escola.")).toBeVisible();
  await expect(page.getByText("Este prefixo já é usado por outra escola.")).toBeVisible();
});

test("the network admin sees only the network's units, read-only", async ({ page }) => {
  test.skip(!network.email || !network.password, "E2E_NETWORK_* not set");
  await signIn(page, network.email!, network.password!);
  await expect(page).toHaveURL(/\/rede$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Minhas unidades");
  await expect(page.getByText("Colégio Demo A").locator("visible=true").first()).toBeVisible();
  await expect(page.getByText(/Colégio E2E/)).toHaveCount(0);
  await page.goto("/admin/escolas");
  await expect(page).toHaveURL(/\/acesso-negado$/);
});

test("a coordinator cannot reach the admin area", async ({ page }) => {
  test.skip(!coordinator.email || !coordinator.password, "E2E_COORDINATOR_* not set");
  await signIn(page, coordinator.email!, coordinator.password!);
  await page.goto("/admin/parceiros");
  await expect(page).toHaveURL(/\/acesso-negado$/);
});

test("filters update the list in place, without reloading the page", async ({ page }) => {
  test.skip(!admin.email || !admin.password, "E2E_ADMIN_* not set");
  await signIn(page, admin.email!, admin.password!);
  await page.goto("/admin/escolas");
  await page.evaluate(() => ((window as unknown as { __noReload: boolean }).__noReload = true));
  await page.getByLabel("Buscar por nome, cidade ou identificador").fill("Demo A");
  await expect(page).toHaveURL(/\/admin\/escolas\?q=Demo\+A$/);
  await expect(page.getByText("Colégio Demo A").locator("visible=true").first()).toBeVisible();
  await expect(page.getByText("Colégio Demo B")).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __noReload?: boolean }).__noReload)).toBe(true);
  await expect(page.getByLabel("Buscar por nome, cidade ou identificador")).toBeFocused();
});

test("on phones the panel has a menu drawer and a bottom bar", async ({ page, isMobile }) => {
  test.skip(!isMobile || !admin.email || !admin.password, "mobile only; E2E_ADMIN_* not set");
  await signIn(page, admin.email!, admin.password!);
  const shortcuts = page.getByRole("navigation", { name: "Atalhos" });
  await expect(shortcuts.getByRole("link")).toHaveCount(4);
  await shortcuts.getByRole("link", { name: "Instituições" }).click();
  await expect(page).toHaveURL(/\/admin\/escolas$/);
  await page.getByRole("button", { name: "Abrir menu" }).click();
  const drawer = page.getByRole("dialog", { name: "Menu" });
  await expect(drawer.getByRole("link", { name: "Parceiros" })).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Sair" })).toBeVisible();
  await drawer.getByRole("link", { name: "Parceiros" }).click();
  await expect(page).toHaveURL(/\/admin\/parceiros$/);
  await expect(drawer).toBeHidden();
});

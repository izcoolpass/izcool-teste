import { expect, test } from "@playwright/test";
import { hasRole, sessionOf } from "./roles";

/**
 * Super admin + network smoke flows against a seeded TEST environment (`npm run db:seed`).
 * Creates a real school named "Colégio E2E …" in the test database on every run.
 *   E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD, E2E_NETWORK_EMAIL / E2E_NETWORK_PASSWORD,
 *   E2E_COORDINATOR_EMAIL / E2E_COORDINATOR_PASSWORD
 */
test.describe("super admin", () => {
test.use(sessionOf("ADMIN"));
test.skip(!hasRole("ADMIN"), "E2E_ADMIN_* not set");

test("super admin creates a school with its coordinator, then activates it", async ({ page }) => {
  const tag = Date.now().toString(36).slice(-5);
  const name = `Colégio E2E ${tag}`;

  await page.goto("/admin");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Visão geral");

  await page.getByRole("link", { name: "Cadastrar instituição" }).first().click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Nova instituição");
  await page.getByLabel("Nome", { exact: true }).fill(name);
  await expect(page.getByLabel("Identificador")).toHaveValue(`colegio-e2e-${tag}`);
  await page.getByLabel("Prefixo do código da carteirinha").fill(`E${tag.toUpperCase()}`.slice(0, 6));
  await page.getByLabel("Nome completo").fill("Coordenadora E2E");
  await page.getByLabel("E-mail").fill(`coord-${tag}@example.com`);
  await page.getByRole("button", { name: "Cadastrar instituição e convidar o responsável" }).click();

  await expect(page).toHaveURL(/\/admin\/instituicoes\/[0-9a-f-]{36}\?criada=1$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
  await expect(page.getByText("Em teste")).toBeVisible();
  await expect(page.getByText(`coord-${tag}@example.com`)).toBeVisible();

  await page.getByRole("button", { name: "Alterar situação" }).click();
  await page.getByLabel("Motivo — fica no histórico de auditoria").fill("Contrato assinado no teste E2E");
  await page.getByRole("button", { name: "Confirmar" }).click();
  // The message shows in the toast and in the page's status region.
  await expect(page.getByText("Situação da instituição atualizada.").locator("visible=true").first()).toBeVisible();
  await expect(page.getByText("Ativa", { exact: true }).locator("visible=true").first()).toBeVisible();

  await page.goto(`/admin/instituicoes?q=${encodeURIComponent(name)}`);
  await expect(page.getByRole("link", { name }).locator("visible=true").first()).toBeVisible();
});

test("duplicate identifiers come back as field errors", async ({ page }) => {
  await page.goto("/admin/instituicoes/nova");
  await page.getByLabel("Nome", { exact: true }).fill("Colégio Demo A");
  await page.getByLabel("Identificador").fill("escola-demo-a");
  await page.getByLabel("Prefixo do código da carteirinha").fill("DEMOA");
  await page.getByLabel("Nome completo").fill("Pessoa Qualquer");
  await page.getByLabel("E-mail").fill("pessoa@example.com");
  await page.getByRole("button", { name: "Cadastrar instituição e convidar o responsável" }).click();
  await expect(page.getByText("Este identificador já é usado por outra escola.").locator("visible=true").first()).toBeVisible();
  await expect(page.getByText("Este prefixo já é usado por outra escola.").locator("visible=true").first()).toBeVisible();
});
});

test.describe("network admin", () => {
test.use(sessionOf("NETWORK"));
test("the network admin sees only the network's units, read-only", async ({ page }) => {
  test.skip(!hasRole("NETWORK"), "E2E_NETWORK_* not set");
  await page.goto("/");
  await expect(page).toHaveURL(/\/rede$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Minhas unidades");
  await expect(page.getByText("Colégio Demo A").locator("visible=true").first()).toBeVisible();
  await expect(page.getByText(/Colégio E2E/)).toHaveCount(0);
  await page.goto("/admin/instituicoes");
  await expect(page).toHaveURL(/\/acesso-negado$/);
});
});

test.describe("coordinator", () => {
test.use(sessionOf("COORDINATOR"));
test("a coordinator cannot reach the admin area", async ({ page }) => {
  test.skip(!hasRole("COORDINATOR"), "E2E_COORDINATOR_* not set");
  await page.goto("/admin/parceiros");
  await expect(page).toHaveURL(/\/acesso-negado$/);
});
});

test.describe("super admin lists", () => {
test.use(sessionOf("ADMIN"));
test.skip(!hasRole("ADMIN"), "E2E_ADMIN_* not set");

test("filters update the list in place, without reloading the page", async ({ page }) => {
  await page.goto("/admin/instituicoes");
  await page.evaluate(() => ((window as unknown as { __noReload: boolean }).__noReload = true));
  await page.getByLabel("Buscar", { exact: true }).fill("Demo A");
  await expect(page).toHaveURL(/\/admin\/instituicoes\?q=Demo\+A$/);
  await expect(page.getByText("Colégio Demo A").locator("visible=true").first()).toBeVisible();
  await expect(page.getByText("Colégio Demo B")).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __noReload?: boolean }).__noReload)).toBe(true);
  await expect(page.getByLabel("Buscar", { exact: true })).toBeFocused();
});

test("on phones the panel has a menu drawer and a bottom bar", async ({ page, isMobile }) => {
  test.skip(!isMobile, "mobile only");
  await page.goto("/admin");
  const shortcuts = page.getByRole("navigation", { name: "Atalhos" });
  await expect(shortcuts.getByRole("link")).toHaveCount(4);
  await shortcuts.getByRole("link", { name: "Instituições" }).click();
  await expect(page).toHaveURL(/\/admin\/instituicoes$/);
  await page.getByRole("button", { name: "Abrir menu" }).click();
  const drawer = page.getByRole("dialog", { name: "Menu" });
  await expect(drawer.getByRole("link", { name: "Parceiros" })).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Sair" })).toBeVisible();
  await drawer.getByRole("link", { name: "Parceiros" }).click();
  await expect(page).toHaveURL(/\/admin\/parceiros$/);
  await expect(drawer).toBeHidden();
});
});

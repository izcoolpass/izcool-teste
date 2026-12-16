import { expect, test, type Page } from "@playwright/test";
import { hasRole, sessionOf, stateFile } from "./roles";

/**
 * D144 + D145 end to end: a holder asks for a dependent, the coordination clicks "Aprovar dependente",
 * and the holder finds the notice. Needs `scripts/seed-test.mjs` (school A has dependents on, 2 free
 * slots; E2E_HOLDER_* is "Tiago Titular", apart from the student whose single-card screens other specs check). An approved slot stays locked for 6 months, so a long-lived TEST database runs out of slots:
 * the test then skips; CI seeds a fresh database every run.
 */
function randomCpf(): string {
  const base = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10));
  const check = (digits: number[]) => ((digits.reduce((sum, d, i) => sum + d * (digits.length + 1 - i), 0) * 10) % 11) % 10;
  const first = check(base);
  return [...base, first, check([...base, first])].join("");
}

/**
 * Opens a holder page. An approved minor is a second card on the login (D144), so the app may ask which
 * card to open first: on CI the desktop run approves one before the mobile run starts.
 */
async function openAsHolder(page: Page, path: string): Promise<void> {
  await page.goto(path);
  if (new URL(page.url()).pathname !== "/escolher-perfil") return;
  await page.getByRole("button", { name: /^Carteirinha de aluno/ }).click();
  await page.waitForURL((url) => url.pathname !== "/escolher-perfil");
  if (new URL(page.url()).pathname !== path) await page.goto(path);
}

test.describe("dependents", () => {
  test.use(sessionOf("HOLDER"));
  test.skip(!hasRole("HOLDER") || !hasRole("COORDINATOR"), "E2E_HOLDER_* and E2E_COORDINATOR_* not set");

  test("the holder asks, the coordination approves, the holder is notified", async ({ page, browser }, info) => {
    test.setTimeout(90_000); // two roles and four pages
    // The notice names only the first name, so it carries the run's tag.
    const first = `Dep${Array.from({ length: 6 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join("")}`;
    const name = `${first} Teste`;

    await openAsHolder(page, "/carteirinha/dependentes");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Dependentes");
    test.skip(await page.getByText("Nenhuma vaga grátis livre agora.").isVisible(), "no free slot left in this database");

    await page.getByLabel("Nome completo").fill(name);
    await page.getByLabel("CPF").fill(randomCpf());
    await page.getByLabel("Data de nascimento").fill("10/05/2015");
    // A click that lands before hydration opens nothing: retry until the list shows.
    const child = page.getByRole("option", { name: "Filho(a)", exact: true });
    await expect(async () => {
      if (!(await child.isVisible())) await page.getByRole("button", { name: /Parentesco/ }).click();
      await expect(child).toBeVisible({ timeout: 5_000 });
    }).toPass();
    await child.click();
    await page.getByRole("button", { name: "Enviar pedido" }).click();
    await expect(page.getByText("Pedido enviado", { exact: true }).locator("visible=true").first()).toBeVisible();

    const school = await browser.newContext({ ...info.project.use, storageState: stateFile("COORDINATOR") });
    try {
      const staff = await school.newPage();
      await staff.goto("/instituicao/dependentes");
      const request = staff.getByRole("article", { name: new RegExp(`^${name}, dependente de `) });
      await request.getByRole("button", { name: "Aprovar" }).click();
      await staff.getByRole("alertdialog", { name: "Aprovar este dependente?" }).getByRole("button", { name: "Aprovar dependente" }).click();
      await expect(staff.getByText("Dependente aprovado. O titular recebeu um aviso por e-mail.").locator("visible=true").first()).toBeVisible();
      await expect(request).toHaveCount(0);
      await staff.getByRole("tab", { name: /^Aprovados/ }).click();
      await expect(staff.getByRole("link", { name }).locator("visible=true").first()).toBeVisible();
    } finally {
      await school.close();
    }

    await openAsHolder(page, "/carteirinha/notificacoes");
    await expect(page.getByText(`O pedido para incluir ${first} como dependente foi aprovado.`)).toBeVisible();
  });
});

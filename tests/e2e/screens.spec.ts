import { createRequire } from "node:module";
import { expect, test, type Page } from "@playwright/test";

/**
 * Key screens of each seeded role, on both projects (desktop and Pixel 7): no page error, no
 * horizontal scroll and no critical axe violation. Serious ones are listed as annotations, not
 * failures, until the existing ones (shared Select placeholder, toast region) are fixed.
 *   E2E_<ROLE>_EMAIL / E2E_<ROLE>_PASSWORD for ADMIN, NETWORK, COORDINATOR, STUDENT
 */
const axePath = createRequire(import.meta.url).resolve("axe-core/axe.min.js");

const ROLES = {
  public: { env: null, routes: ["/login", "/site"] },
  ADMIN: { env: "ADMIN", routes: ["/admin", "/admin/escolas", "/admin/redes"] },
  NETWORK: { env: "NETWORK", routes: ["/rede"] },
  COORDINATOR: { env: "COORDINATOR", routes: ["/escola", "/escola/dependentes", "/escola/avisos"] },
  STUDENT: { env: "STUDENT", routes: ["/carteirinha", "/carteirinha/notificacoes", "/carteirinha/dependentes"] },
} as const;

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("E-mail ou CPF").fill(email);
  await page.getByLabel("Senha", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Entrar no Izcool pass" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

type AxeResult = { violations: Array<{ id: string; impact: string | null; nodes: unknown[] }> };

for (const [name, role] of Object.entries(ROLES)) {
  test(`screens of ${name}: no page error, no horizontal scroll, no critical axe violation`, async ({ page }) => {
    const email = role.env && process.env[`E2E_${role.env}_EMAIL`];
    const password = role.env && process.env[`E2E_${role.env}_PASSWORD`];
    test.skip(role.env !== null && (!email || !password), `E2E_${role.env}_* not set`);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    if (email && password) await signIn(page, email, password);

    for (const route of role.routes) {
      errors.length = 0;
      const response = await page.goto(route, { waitUntil: "networkidle" });
      expect(response?.status(), `${route} status`).toBeLessThan(400);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${route} horizontal scroll`).toBeLessThanOrEqual(0);
      await page.addScriptTag({ path: axePath });
      const axe = await page.evaluate(() => (window as unknown as { axe: { run: (o: object) => Promise<AxeResult> } }).axe.run({ runOnly: ["wcag2a", "wcag2aa"] }));
      const critical = axe.violations.filter((v) => v.impact === "critical").map((v) => v.id);
      const serious = axe.violations.filter((v) => v.impact === "serious").map((v) => `${v.id} (${v.nodes.length})`);
      if (serious.length) test.info().annotations.push({ type: "axe serious", description: `${route}: ${serious.join(", ")}` });
      expect(critical, `${route} critical axe violations`).toEqual([]);
      expect(errors, `${route} page errors`).toEqual([]);
    }
  });
}

import { createRequire } from "node:module";
import { expect, test } from "@playwright/test";
import { hasRole, sessionOf, type Role } from "./roles";

/**
 * Key screens of each seeded role, on both projects (desktop and Pixel 7): no page error, no
 * horizontal scroll and no critical axe violation. Serious ones are listed as annotations, not
 * failures, until the existing ones (shared Select placeholder, toast region) are fixed.
 * Signed-in roles reuse the session saved by auth.setup.ts.
 */
const axePath = createRequire(import.meta.url).resolve("axe-core/axe.min.js");

const SCREENS: ReadonlyArray<{ role: Role | null; routes: string[] }> = [
  { role: null, routes: ["/login", "/site"] },
  { role: "ADMIN", routes: ["/admin", "/admin/instituicoes", "/admin/redes", "/admin/encerramentos"] },
  { role: "NETWORK", routes: ["/rede"] },
  { role: "COORDINATOR", routes: ["/instituicao", "/instituicao/membros", "/instituicao/moderacao", "/instituicao/dependentes", "/instituicao/avisos"] },
  { role: "STUDENT", routes: ["/carteirinha", "/carteirinha/notificacoes", "/carteirinha/dependentes"] },
];

type AxeResult = { violations: Array<{ id: string; impact: string | null; nodes: unknown[] }> };

for (const { role, routes } of SCREENS) {
  test.describe(`screens of ${role ?? "public"}`, () => {
    if (role) test.use(sessionOf(role));

    test("no page error, no horizontal scroll, no critical axe violation", async ({ page }) => {
      test.skip(role !== null && !hasRole(role), `E2E_${role}_* not set`);
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));

      for (const route of routes) {
        errors.length = 0;
        const response = await page.goto(route, { waitUntil: "networkidle" });
        expect(response?.status(), `${route} status`).toBeLessThan(400);
        if (role) expect(new URL(page.url()).pathname, `${route} stayed signed in`).not.toBe("/login");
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
  });
}

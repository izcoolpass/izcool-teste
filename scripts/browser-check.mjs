// Visual/behavioural check of a running local app (http://localhost:3000). Builds and starts nothing.
//
// Usage:
//   node scripts/browser-check.mjs --as coordenacao --routes /instituicao,/instituicao/membros --widths 390,1280 \
//     --out <dir> [--above-fold "Confirmar"] [--base http://localhost:3000]
//
// --as       aluno | coordenacao | loja | admin | rede | secretaria | multi | public (no login). Default: public.
// Passwords are read from the owner's git-ignored login.txt (or env LOGIN_FILE) and never printed.
// Chromium: env CHROMIUM_PATH, else %LOCALAPPDATA%\ms-playwright\chromium-1200\chrome-win64\chrome.exe.
// Exit code 1 when a page error, horizontal scroll or a missing above-the-fold button is found.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const EMAILS = {
  admin: "seed-admin@unipass.test",
  rede: "seed-rede@unipass.test",
  coordenacao: "seed-coordenacao@unipass.test",
  secretaria: "seed-secretaria@unipass.test",
  loja: "seed-loja@unipass.test",
  aluno: "seed-aluno@unipass.test",
  multi: "seed-multi@unipass.test",
};

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback;
};
const role = opt("--as", "public");
const base = opt("--base", "http://localhost:3000").replace(/\/$/, "");
// Git Bash on Windows rewrites a leading "/x" argument into "C:/Program Files/Git/x" (MSYS path
// conversion). Undo it, and accept routes written without the leading slash.
const toRoute = (r) => {
  const msys = r.match(/^[A-Za-z]:[\\/].*?[\\/]Git([\\/].*)$/);
  const path = (msys ? msys[1] : r).replace(/\\/g, "/");
  return path.startsWith("/") ? path : `/${path}`;
};
const routes = opt("--routes", "/").split(",").map((r) => r.trim()).filter(Boolean).map(toRoute);
const widths = opt("--widths", "390,1280").split(",").map(Number).filter(Boolean);
const outDir = opt("--out", join(process.env.TEMP ?? ".", "browser-check"));
const aboveFold = opt("--above-fold", "");

function die(message) {
  console.error(message);
  process.exit(2);
}

function passwordFor(email) {
  const file = process.env.LOGIN_FILE ?? "login.txt";
  if (!existsSync(file)) die(`Cannot read ${file}: ask the owner for the seed passwords (or set LOGIN_FILE).`);
  const line = readFileSync(file, "utf8").split(/\r?\n/).find((l) => l.includes(email));
  const password = line?.slice(line.indexOf(email) + email.length).trim().split(/\s+/)[0];
  if (!password) die(`No password for ${role} in ${file}. Re-run the seed (npm run db:seed) and update the file.`);
  return password;
}

const chromePath =
  process.env.CHROMIUM_PATH ?? join(process.env.LOCALAPPDATA ?? "", "ms-playwright", "chromium-1200", "chrome-win64", "chrome.exe");
if (!existsSync(chromePath)) die("Chromium not found. Set CHROMIUM_PATH to a chrome executable.");
if (role !== "public" && !EMAILS[role]) die(`Unknown role "${role}". Use: ${Object.keys(EMAILS).join(", ")}, public.`);

mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ executablePath: chromePath, headless: true });
let problems = 0;
const report = (line) => console.log(line);

try {
  for (const width of widths) {
    const context = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 800 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    page.on("console", (m) => m.type() === "error" && errors.push(`console: ${m.text().slice(0, 200)}`));

    if (role !== "public") {
      await page.goto(`${base}/login`, { waitUntil: "networkidle" });
      // The login form's accessible labels (checked in the browser on 2026-11-15).
      await page.getByLabel("E-mail ou CPF").fill(EMAILS[role]);
      await page.getByLabel("Senha", { exact: true }).fill(passwordFor(EMAILS[role]));
      await page.getByRole("button", { name: "Entrar no izcool pass" }).click();
      try {
        await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 15_000 });
      } catch {
        report(`[${width}] LOGIN FAILED for ${role} (wrong password in login.txt or the rate limit was hit)`);
        process.exit(1);
      }
    }

    for (const route of routes) {
      errors.length = 0;
      const response = await page.goto(`${base}${route}`, { waitUntil: "networkidle" });
      const slug = route.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "home";
      const file = join(outDir, `${role}-${slug}-${width}.png`);
      await page.screenshot({ path: file, fullPage: true });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      const notes = [];
      if (response && response.status() >= 400) notes.push(`HTTP ${response.status()}`);
      if (overflow > 0) notes.push(`HORIZONTAL SCROLL +${overflow}px`);
      if (errors.length) notes.push(...errors.slice(0, 5));
      if (aboveFold) {
        const button = page.getByRole("button", { name: aboveFold }).first();
        const box = (await button.count()) ? await button.boundingBox() : null;
        const visible = box && box.y + box.height <= page.viewportSize().height;
        notes.push(box ? (visible ? `"${aboveFold}" above the fold` : `"${aboveFold}" BELOW THE FOLD (y=${Math.round(box.y)})`) : `"${aboveFold}" NOT FOUND`);
        if (!visible) problems++;
      }
      if (notes.some((n) => /^(HTTP|HORIZONTAL|pageerror|console)/.test(n))) problems++;
      report(`[${width}] ${route} -> ${page.url().replace(base, "") || "/"} | ${notes.join(" | ") || "ok"} | ${file}`);
    }
    await context.close();
  }
} finally {
  await browser.close();
}
process.exit(problems ? 1 : 0);

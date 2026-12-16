// Measures the signed-in pages: time per request and database round trips per page (the `db trips`
// line the app logs outside production). Fully automatic: it keeps its own `perf-*@unipass.test`
// logins (fresh random passwords every run, so the seeded logins you use by hand are untouched),
// seeds one approved and one pending photo, starts the built app, signs in, and prints a table.
//
// Needs `npm run db:seed` (demo network) and `npm run build`. `npm run db:seed-volume` adds the
// "Colégio Volume" pages. CI runs it on every PR and writes the table to the job summary.
//
// Safety (AGENTS.md): only local databases or projects listed in ALLOWED_TEST_PROJECT_REFS, and the
// app under test must run on this machine.
//
// Usage: node --env-file=.env.local scripts/perf-pages.mjs [--runs 4] [--port 3100] [--summary file.md]
import { spawn } from "node:child_process";
import { appendFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { parseArgs } from "node:util";
import { createServerClient } from "@supabase/ssr";
import sharp from "sharp";
import { fixtures, openTestTarget } from "./lib/test-target.mjs";

const { values } = parseArgs({
  options: { runs: { type: "string", default: "4" }, port: { type: "string", default: "3100" }, summary: { type: "string" } },
});
const runs = Number(values.runs);
const port = Number(values.port);
const base = `http://127.0.0.1:${port}`;
if (!existsSync(".next/BUILD_ID")) {
  console.error("No production build: run `npm run build` first.");
  process.exit(2);
}

const target = openTestTarget();
const { sql, supabase, label } = target;
const { account, card, role } = fixtures(target);

// --- Fixtures ------------------------------------------------------------------------------------
const PHOTO_BUCKET = "member-photos";

async function storedPhoto(memberId) {
  const path = `${memberId}/${crypto.randomUUID()}.webp`;
  const webp = await sharp({ create: { width: 480, height: 640, channels: 3, background: { r: 120, g: 144, b: 168 } } }).webp().toBuffer();
  const { error } = await supabase.storage.from(PHOTO_BUCKET).upload(path, webp, { contentType: "image/webp" });
  if (error) throw new Error(`photo upload failed: ${error.message}`);
  return path;
}

/** Drives a photo through the same trigger-checked transitions the app uses: draft → pending (→ approved). */
async function photo(memberId, schoolId, memberAccountId, reviewerAccountId, finalStatus) {
  const [exists] = await sql`select 1 from app.member_photos where member_id = ${memberId} and is_current and status = ${finalStatus}`;
  if (exists) return;
  const path = await storedPhoto(memberId);
  await sql.begin(async (tx) => {
    const [row] = await tx`insert into app.member_photos (member_id, school_id, storage_path) values (${memberId}, ${schoolId}, ${path}) returning id`;
    await tx`select set_config('request.jwt.claim.sub', ${memberAccountId}, true)`;
    await tx`update app.member_photos set status = 'pending' where id = ${row.id}`;
    if (finalStatus === "approved") {
      await tx`select set_config('request.jwt.claim.sub', ${reviewerAccountId}, true)`;
      await tx`update app.member_photos set status = 'approved' where id = ${row.id}`;
    }
  });
}

async function prepare() {
  const [network] = await sql`select id from app.networks where slug = 'rede-demo'`;
  const [schoolA] = await sql`select id from app.schools where slug = 'escola-demo-a'`;
  if (!network || !schoolA) throw new Error("Demo data not found: run `npm run db:seed` first.");
  const [volume] = await sql`select id from app.schools where slug = 'escola-volume'`;

  const escola = await account("perf-escola@unipass.test", "Perf Coordenação");
  await role(escola.id, "school_admin", { schoolId: schoolA.id });
  const rede = await account("perf-rede@unipass.test", "Perf Rede");
  await role(rede.id, "network_admin", { networkId: network.id });
  const aluno = await account("perf-aluno@unipass.test", "Perf Aluno");
  const cardId = await card(schoolA.id, aluno.id, "Perf Aluno");
  await photo(cardId, schoolA.id, aluno.id, escola.id, "approved");
  await photo(cardId, schoolA.id, aluno.id, escola.id, "pending");
  const [approved] = await sql`select id from app.member_photos where member_id = ${cardId} and is_current and status = 'approved'`;

  const groups = [
    { login: escola, pages: ["/instituicao", "/instituicao/membros", `/instituicao/membros/${cardId}`, "/instituicao/fotos"] },
    { login: rede, pages: ["/rede"] },
    { login: aluno, pages: ["/carteirinha", "/carteirinha/historico", "/carteirinha/foto", `/api/fotos/${approved.id}`] },
  ];
  if (volume) {
    const big = await account("perf-volume@unipass.test", "Perf Volume");
    await role(big.id, "school_admin", { schoolId: volume.id });
    const [[someone], [{ total }]] = await Promise.all([
      sql`select id from app.members where school_id = ${volume.id} and kind = 'student' order by full_name offset 1000 limit 1`,
      sql`select count(*)::int as total from app.members where school_id = ${volume.id}`,
    ]);
    const tag = ` (volume ${total})`;
    groups.push({ login: big, tag, pages: ["/instituicao", "/instituicao/membros", "/instituicao/membros?page=60", ...(someone ? [`/instituicao/membros/${someone.id}`] : [])] });
  }
  return groups;
}

// --- App under test ------------------------------------------------------------------------------
const tripLines = [];

function startApp() {
  const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
  const child = spawn(process.execPath, [next, "start", "-p", String(port), "-H", "127.0.0.1"], { env: process.env, stdio: ["ignore", "pipe", "pipe"] });
  let buffer = "";
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.includes('"db trips"')) continue;
      try {
        tripLines.push(JSON.parse(line).meta);
      } catch {
        // Not one of ours.
      }
    }
  });
  child.stderr.on("data", (chunk) => process.stderr.write(chunk));
  return child;
}

async function waitForApp() {
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(`${base}/login`)).ok) return;
    } catch {
      // Not listening yet.
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("the app did not start within 60 s");
}

/** Signs in through Supabase Auth exactly like the login form, keeping the cookies the app expects. */
async function signIn({ email, password }) {
  const jar = new Map();
  const client = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (list) => {
        for (const { name, value } of list) {
          if (value) jar.set(name, value);
          else jar.delete(name);
        }
      },
    },
    auth: { flowType: "implicit", detectSessionInUrl: false, persistSession: true, autoRefreshToken: false },
  });
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`sign-in failed for ${email}: ${error.message}`);
  return { client, cookie: () => [...jar].map(([name, value]) => `${name}=${value}`).join("; ") };
}

async function tripsFor(path, seenBefore) {
  const bare = path.split("?")[0];
  // Route handlers have no React render, so the app does not count their trips.
  if (bare.startsWith("/api/")) return null;
  for (let i = 0; i < 40; i++) {
    const line = tripLines.slice(seenBefore).find((t) => t.path === bare);
    if (line) return line;
    await new Promise((r) => setTimeout(r, 50));
  }
  return null;
}

async function measure(path, cookie) {
  const seenBefore = tripLines.length;
  const started = performance.now();
  const response = await fetch(`${base}${path}`, { headers: { cookie }, redirect: "manual" });
  const ttfb = performance.now() - started;
  const cache = response.headers.get("cache-control") ?? "";
  await response.arrayBuffer();
  const total = performance.now() - started;
  if (response.status !== 200) throw new Error(`${path} answered ${response.status} ${response.headers.get("location") ?? ""}`);
  return { ttfb, total, cache, trips: await tripsFor(path, seenBefore) };
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const ms = (x) => `${Math.round(x)}`;

// --- Run -----------------------------------------------------------------------------------------
let app;
const results = [];
let failed = false;
try {
  const groups = await prepare();
  app = startApp();
  await waitForApp();
  for (const group of groups) {
    const session = await signIn(group.login);
    for (const path of group.pages) {
      try {
        await measure(path, session.cookie()); // warm-up: compiles caches, opens the pool
        const samples = [];
        for (let i = 0; i < runs; i++) samples.push(await measure(path, session.cookie()));
        const t = samples.at(-1).trips;
        results.push({
          page: `${path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/, "[id]")}${group.tag ?? ""}`,
          median: median(samples.map((s) => s.total)),
          min: Math.min(...samples.map((s) => s.total)),
          ttfb: median(samples.map((s) => s.ttfb)),
          trips: t ? `${t.trips}` : "–",
          transactions: t ? `${t.transactions}` : "–",
          statements: t ? `${t.statements}` : "–",
          cache: samples.at(-1).cache,
        });
      } catch (error) {
        failed = true;
        results.push({ page: path, error: error.message });
      }
    }
    await session.client.auth.signOut({ scope: "local" });
  }
} finally {
  app?.kill();
  await sql.end({ timeout: 5 });
}

const header = ["Page", "Median ms", "Min ms", "TTFB ms", "DB trips", "Transactions", "Statements", "Cache-Control"];
const rows = results.map((r) =>
  r.error ? [r.page, `FAILED: ${r.error}`, "", "", "", "", "", ""] : [r.page, ms(r.median), ms(r.min), ms(r.ttfb), r.trips, r.transactions, r.statements, r.cache],
);
const widths = header.map((h, i) => Math.max(h.length, ...rows.map((r) => String(r[i]).length)));
const line = (cells) => cells.map((c, i) => String(c).padEnd(widths[i])).join("  ");
console.log(`\nPages on ${label}, ${runs} runs each after a warm-up (production build on this machine):\n`);
console.log(line(header));
for (const r of rows) console.log(line(r));

if (values.summary) {
  const md = [
    `### Page performance (${label}, ${runs} runs, production build)`,
    "",
    `| ${header.join(" | ")} |`,
    `| ${header.map(() => "---").join(" | ")} |`,
    ...rows.map((r) => `| ${r.join(" | ")} |`),
    "",
  ].join("\n");
  appendFileSync(values.summary, md);
}
process.exit(failed ? 1 : 0);

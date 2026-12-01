// Last resort when someone lost the phone AND the recovery codes (D120, D154): removes every two-step
// factor of that account and revokes its recovery codes. A super admin is asked to register a new app at the
// next sign-in (D120); anyone else signs in with the password only until they turn the second step on again.
//
// Safety (AGENTS.md): same gate as scripts/create-super-admin.mjs (scripts/lib/production-gate.mjs).
// On production it needs `--production`, MIGRATE_PRODUCTION_REF, an interactive terminal and the
// passphrase typed by the operator. An AI agent must never run the production path.
//
// Usage (call node directly: PowerShell swallows the `--` of `npm run`):
//   node --env-file=.env.local scripts/reset-mfa.mjs --email=you@domain.com
//   add --production for production.
import { createClient } from "@supabase/supabase-js";
import postgres from "postgres";
import { supabaseUrlRef } from "./lib/db-target.mjs";
import { requireWritableTarget } from "./lib/production-gate.mjs";

const argv = process.argv.slice(2);
const flags = new Set(argv.filter((a) => !a.includes("=")));
const value = (key) => argv.find((a) => a.startsWith(`--${key}=`))?.slice(key.length + 3).trim();

const email = value("email")?.toLowerCase();
if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 254) fail("--email=<address> is required and must be an e-mail address.");

const url = process.env.DIRECT_DATABASE_URL ?? process.env.DATABASE_URL;
const apiUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secretKey = process.env.SUPABASE_SECRET_KEY;
if (!url || !apiUrl || !secretKey) fail("DATABASE_URL (or DIRECT_DATABASE_URL), NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY must be set.");

const target = await requireWritableTarget(url, flags);
// The Auth user and the account row must be in the same project.
if (!target.isLocal && supabaseUrlRef(apiUrl) !== target.ref) fail("NEXT_PUBLIC_SUPABASE_URL and the database URL point at different projects.");

const sql = postgres(url, { prepare: false, max: 1, onnotice: () => undefined });
const admin = createClient(apiUrl, secretKey, { auth: { persistSession: false, autoRefreshToken: false } }).auth.admin;

try {
  const [account] = await sql`select id, full_name from app.accounts where email = ${email}`;
  if (!account) fail("No account has this e-mail. Nothing was changed.", false);

  const { data, error } = await admin.mfa.listFactors({ userId: account.id });
  if (error) throw new Error(`Auth refused to list the factors: ${error.message}`);
  for (const factor of data.factors) {
    const removed = await admin.mfa.deleteFactor({ id: factor.id, userId: account.id });
    if (removed.error) throw new Error(`Auth refused to remove factor ${factor.id}: ${removed.error.message}`);
  }

  // One transaction: codes revoked, every session ended, the person told, the critical event and the audit row.
  const { revoked, sessions } = await sql.begin(async (tx) => {
    const rows = await tx`update app.mfa_recovery_codes set used_at = now() where account_id = ${account.id} and used_at is null returning id`;
    const gone = await tx`delete from auth.sessions where user_id = ${account.id}::uuid returning id`;
    // D154: an optional second step stays off until the person turns it on again (the super admin is still asked by D120).
    await tx`update app.accounts set mfa_required = false where id = ${account.id}::uuid`;
    await tx`insert into app.outbox (topic, payload)
      select 'email.notice', jsonb_build_object('kind', 'mfa_changed', 'to', a.email::text, 'data', jsonb_build_object('what', 'reset'))
        from app.accounts a where a.id = ${account.id}::uuid`;
    await tx`select app_private.log_security_event(
      'account.mfa_reset', 'critical'::app.security_severity, null::smallint,
      encode(sha256(convert_to('account.mfa_reset|' || ${account.id}::text || '|' || clock_timestamp()::text, 'utf8')), 'hex'),
      ${account.id}::uuid, null::uuid, null::uuid, null::inet, null, null, null,
      'Verificação em duas etapas redefinida pelo script', null, '{"origem":"scripts/reset-mfa.mjs"}'::text::jsonb)`;
    await tx`select app.write_audit('account.mfa_reset', 'account', ${account.id}::uuid, null, null, null, null, 'scripts/reset-mfa.mjs')`;
    return { revoked: rows.length, sessions: gone.length };
  });

  console.log(`\nVerificação em duas etapas redefinida em ${target.isLocal ? "local" : target.ref}.`);
  console.log(`  conta:                    ${email}`);
  console.log(`  apps removidos:           ${data.factors.length}`);
  console.log(`  códigos de recuperação revogados: ${revoked}`);
  console.log(`  sessões encerradas:       ${sessions}`);
  console.log("\nSuper admin: no próximo login, o painel pede um app novo. Outras contas: entram só com a senha até ativar de novo em Minha conta.\n");
} catch (error) {
  console.error(`\nFailed: ${error.message}`);
  process.exitCode = 1;
} finally {
  await sql.end({ timeout: 5 });
}

function fail(message, usage = true) {
  console.error(`Refused: ${message}`);
  if (usage) console.error("Usage: node --env-file=.env.local scripts/reset-mfa.mjs --email=you@domain.com [--production]");
  process.exit(2);
}

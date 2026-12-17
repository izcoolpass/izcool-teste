---
name: new-migration
description: Checklist for adding a database migration to izcool pass (new SQL file, RLS and grants, FK indexes, function lock-down, Drizzle mirror, drift test, apply to the TEST project, tenant-isolation integration test). Use for any schema or SQL function change.
---

# new-migration

SQL in `supabase/migrations/` is the source of truth (D75). The Drizzle schema in `db/schema` is a typed mirror, drift-tested. Schema `app` is not exposed to the Data API (D63).

1. **New file, never edit an applied one.** Name it `YYYYMMDDHHMMSS_short_name.sql`, later than the newest in `supabase/migrations/`. Make it re-runnable where cheap (`if not exists`).
2. **Constraints in the DB**: real FKs with explicit `ON DELETE` (RESTRICT by default), UNIQUE and CHECK constraints, and an index for every FK and every hot filter.
3. **New table**: enable RLS, write the policies, review grants (nothing to `anon`; sessions only what they need). Follow the pattern in `20260928000500_partners_offers.sql`.
4. **New SQL function**: guard inside the function, `search_path` pinned, EXECUTE grant reviewed. If sessions call it, add it to the allowlist in `lock_down_functions()` (see `20260928001000_function_privileges.sql` and later migrations that re-run it) and to `tests/integration/core/db-privileges.test.ts`.
5. **Drizzle mirror**: update `db/schema/*` to match column for column, then run the drift test (`npm run test:integration -- tests/integration/core/`).
6. **One use case = one transaction**, with the audit row written inside it. Timestamps lose microseconds through JS: never match on a timestamp read back (partitioned `redemptions`: look up by `id`).
7. **Apply to the TEST project only**: `npm run db:status`, then `npm run db:migrate` (refuses non-test targets). Production migration needs `--production`, `MIGRATE_PRODUCTION_REF`, an interactive terminal and the AGENTS.md passphrase typed by the owner. Never use `supabase db push` (blocked).
8. **Integration test** in the group folder of its subject (`tests/integration/<group>/`) that proves tenant isolation (a user of school B cannot read or change school A rows) and the new constraints. Every test rolls back.
9. New secret? Add it to the env schema and `.env.example`. Then `npm run verify` and the groups the `ship-round` table asks for a migration.
10. Consider `supabase:supabase-postgres-best-practices` for indexes and RLS review.

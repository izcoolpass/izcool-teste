# izcool pass — engineering rules

Read [AGENTS.md](AGENTS.md) first (production passphrase, forbidden actions, commit identity).
Map of all docs: [docs/README.md](docs/README.md); domain glossary: [CONTEXT.md](CONTEXT.md).
Source of truth: `SPECKS/` (architecture, data, security findings V01–V34) → `docs/DECISIONS.md`
(D01–D179) → `docs/PRD.md`. Visual source of truth: `docs/design-system/izcool-pass-design-system.html`
(the live `:root` block) + `docs/design-system/DESIGN-SYSTEM-IA.md`; the old Stitch screens were removed (D127): layout follows the existing app screens.
UI copy is **pt-BR** ("você", no "!"); code, comments and identifiers are English.

## Stack
Next.js 16 (App Router, `--webpack`, D61) · React 19 · TypeScript strict · Tailwind v4 ·
react-aria-components (D65) · Supabase (Postgres, Auth, Storage, Vault) · Drizzle ORM (D62) · zod 4 ·
Vitest · Playwright.

## Architecture (SPECKS/REBUILD-BLUEPRINT.md §3.2; phases and status in docs/ROADMAP.md)
```
src/app/             routing + thin adapters. No queries, no business logic.
src/modules/<m>/     domain/ (pure) · application/ (use cases, ports, zod DTOs) ·
                     infrastructure/ (Drizzle repos, SQL-function calls, adapters) · ui/ · index.ts
src/shared/          kernel/ · domain/ (Cpf, MemberCode, Money…) · infrastructure/ · ui/ · config/
db/schema/           Drizzle TYPED MIRROR of the SQL (schema `app`, not exposed — D63); drift-tested
supabase/migrations/ SQL-first migrations = source of truth (D75). Never edit an applied one; add a new file.
```
- Import a module only through `modules/<m>/index.ts`. `npm run boundaries` enforces the layers.
- **The browser never talks to Supabase.** No browser Supabase client exists.
- The privileged client is importable only from `*/infrastructure/privileged*.ts` (ESLint).

## Role rules (from docs/other-skills.md — mandatory)

**Backend**
- Handler/action → use case → repository. Handlers only parse input, call the use case and shape the response.
- Every boundary has a zod DTO. Never `any`. Invalid input → 400/422 (route handlers) or a typed error (actions).
- Every action and handler returns `{ success: true, data }` or
  `{ success: false, error: { code, message, fields? } }` (`src/shared/kernel/result.ts`).
- Use only APIs that exist in installed packages. Never invent library methods.

**Database**
- Real FKs with explicit `ON DELETE` (RESTRICT by default). UNIQUE/CHECK constraints live in the DB.
- Index every FK and hot filter.
- No N+1: joins or `inArray`, never a query inside a loop.
- **One use case = one transaction**, and the audit row is written inside it.
- Check column names against `db/schema` before writing a query.
- **Timestamps lose µs through JS** (postgres.js/`Date` are ms-precision; Postgres stores µs). Never
  match on a timestamp read back into JS — e.g. `redemptions` partition key: look up by `id`, and
  resolve `(id, created_at)` inside SQL.

**Frontend**
- Server Components by default. `"use client"` only on interactive leaves.
- Provide `loading.tsx` and `error.tsx`, and show pending states with `useTransition`/`useActionState`.
- Use semantic HTML, keyboard support and ARIA.
- One `<h1>` per route. Touch targets are 44px.
- Components stay **under 120 lines** and files under ~300 lines (D36).
- Style with tokens only: no raw hex, no arbitrary spacing. Statuses are always color + icon + text.

**AppSec**
- **Check ownership on every mutation** (against IDOR): the actor's tenant scope must match the target row.
- Env access goes through `serverEnv()` only.
- Rate-limit public, auth and form endpoints.
- Sniff magic bytes and re-encode every upload.
- No `dangerouslySetInnerHTML`. Mask CPF everywhere.
- Log through the PII scrubber.
- Links never go to operators (D71).

**Quality gate**
- No placeholders, `// TODO` or truncated code. Deliver runnable code.
- Confirm a symbol exists before you reference it.
- If a spec is ambiguous, ask rather than guess.
- Keep domain logic pure and unit-tested.

## Commands
- `npm run verify`: typecheck, lint, boundaries, unit and component tests (about 1 min). Must pass before every commit that changes code.
- `npm run test:integration -- tests/integration/<group>/`: needs a local or allow-listed test DB (every test rolls
  back). Run the groups the change needs (table in the `ship-round` skill); without a path it runs all of them,
  about 15 min here against 2.5 min in CI. One run at a time: two runs share the same test accounts and fail each
  other. A bare `npx vitest run` includes it; name the project.
- `npm run db:migrate` / `db:status`: apply/list migrations (refuses non-test targets; production needs
  `--production`, `MIGRATE_PRODUCTION_REF`, an interactive terminal and the AGENTS.md passphrase typed at the prompt).
- New SQL function? Add it to `lock_down_functions()` allowlist if sessions call it, and to
  `tests/integration/core/db-privileges.test.ts`.
- `npm run dev` / `npm run build`.
- `node scripts/gen-keys.mjs`: generates the secrets for `.env.local`.

## Working in this repo

**Start of every session**
- Read `docs/ROADMAP.md` (status, next steps), `git status`, `gh pr list`. Do not redo merged work.
- Default target is the TEST environment (`izcoolpass/izcool-teste` repo, `izcool-teste` Supabase on the
  old Supabase account, https://izcool-teste-alpha.vercel.app). Production rules: AGENTS.md.

**Models and agents**
- Main session: Opus 5.5 at medium reasoning; it plans, decides and reviews. Coding agents: Sonnet 5.5 at
  medium effort. Fable 5.2 only when it is available (rate limits); if a Fable agent stops on a limit,
  resume it later or hand the rest to Opus/Sonnet.
- Haiku 5.5 only for very well-structured, predictable routines (fixed checklists, mechanical renames,
  listing or counting). Anything that needs judgment or planning goes to Opus; code goes to Sonnet.
- Larger rounds get an Opus review (read-only agent) before asking the owner about the PR.
- Parallel agents each get an explicit list of files they own and a list they must not touch. No agent
  runs state-changing git, builds, migrations or the seed.
- Never `isolation: "worktree"` here.

**Git**
- Branch from `main`: `feat/d###-…`, `fix/…`, `docs/…`, `chore/…`. One PR per subject (D158).
- `main` holds only owner-validated work (D158): the owner tests each PR on its Vercel preview before merging.
  Label new PRs `aguardando-validação`; the owner switches them to `validado` or `não-enviar-ainda`.
- Stage by explicit path and read `git status --short` before every commit. Never `git add -A`,
  `git add .` or `git commit -a` (the owner keeps credential notes like `login.txt` in the root).
- Do not open a PR only for validation totals, ticks or small notes: commit them on the next code branch. A docs-only PR is
  for a document that stands alone; name its branch `docs/…` (no CI run beyond the secret scan, no Vercel preview).
- Commit as `izcoolpass` (AGENTS.md). Never force-push.
- Always ask the owner before pushing a branch or opening a PR. The owner merges: Claude never runs
  `gh pr merge`; after CI it reports the result and the link.
- Only the owner pushes to `producao` (`git push producao main`, typed in their own terminal). Claude
  prepares the release and shows the summary; it never pushes to that remote.
- `.claude/settings.json` registers a hook (`scripts/claude-hooks/guard-bash.mjs`) that blocks these
  commands, pushes to `producao`, force pushes, `supabase db push|link`, `--production` seeds and commits
  with `login.txt`, `.env*` (except `.env.example`) or a file over 1 MB staged.

**Definition of done**
1. `npm run verify` and the MUST checks of the change (table in the `ship-round` skill) pass here; the PR's CI, which
   runs every test and the build, is green before the owner merges (docs-only changes: none of them).
2. Every changed screen was opened at 390 px and 1280 px with the seed logins (skill `browser-check`) and
   the screenshots were looked at.
3. Larger rounds: Opus review done, blockers fixed.
4. A changed product rule is the next D-number in `docs/DECISIONS.md`; bump the range at the top of this file.
5. `docs/ROADMAP.md` updated when a step finishes or appears.
6. The report to the owner says what was verified and what was not.

**Test data**
- Records created only to test (attendants, requests, addresses) are deleted afterwards (skill `test-data`:
  a transaction that first checks the target is the test project). What cannot be deleted (history) is
  reported to the owner.

**This machine (Windows)**
- The project lives at `C:\dev\izcool-system`, outside OneDrive; `node_modules` and `.next` are real folders.
  Build fails with `EPERM … .next`: stop the server on port 3000, run
  `cmd //c "attrib -R -P /S /D .next\*"`, delete `.next`, build again.
- Playwright: launch Chromium with
  `executablePath = %LOCALAPPDATA%\ms-playwright\chromium-1200\chrome-win64\chrome.exe`.
- Seed passwords are in the owner's git-ignored `login.txt` in the repo root (`C:\dev\izcool-system`). Read them, never print or commit them.

**Skills**
- Project (`.claude/skills/`): `browser-check`, `ship-round`, `new-migration`, `new-screen`, `test-data`.
- Installed, use when they fit:

| Skill | When |
| --- | --- |
| `design:accessibility-review` | after a screen redesign, before the PR |
| `design:design-critique` | the owner sends screenshots with "make it better" |
| `code-review` / `security-review` | the Opus review step of a round |
| `supabase:supabase-postgres-best-practices` | new SQL, indexes, RLS |
| `mattpocock-skills:diagnosing-bugs` | "it doesn't work" reports |
| `mattpocock-skills:tdd` | domain rules (limits, onboarding steps, time zones) |
| `simplify` | after a big round, to trim duplicated code |

## Security checklist for every PR
- New table: RLS policy + grants reviewed, FK indexes.
- New SQL function: internal guard, `search_path` pinned, EXECUTE grant reviewed.
- New upload: goes through the server image pipeline.
- New secret: added to the env schema and `.env.example`.
- New route: added to the route-access map (fail closed).

---
name: ship-round
description: Finish a round of work on izcool pass: verify, the test groups the change needs, browser check, Opus review, decision and roadmap updates, stage by path, commit, then ask the owner before pushing and opening the PR. Never merges. Use when a feature or fix is code-complete.
---

# ship-round

The definition of done in CLAUDE.md, as an ordered checklist. Stop and fix at the first failure.

1. **Branch**: not on `main`. Branch names `feat/...`, `fix/...`, `docs/...`, from `main`. One PR per round.
2. **Verify**: `npm run verify` (typecheck, lint, boundaries, unit and component tests). Always all of it: about 1 min.
3. **Test groups**: the MUST column of "What to run" below, then each MAYBE whose condition is true.
4. **Build**: only when the table asks for it, or when the browser check needs the app running. On `EPERM ... .next`: stop the server on port 3000, `cmd //c "attrib -R -P /S /D .next\*"`, delete `.next`, build again.
5. **Browser check**: for every changed screen, use the `browser-check` skill at 390 and 1280 px and look at the screenshots. Clean up test data with `test-data`.
6. **Review**: for a larger round, an Opus agent, read-only, runs `code-review` and `security-review` on the diff. Fix its blockers first. For redesigns also `design:accessibility-review`.
7. **Records**: a changed product rule gets the next D-number in `docs/DECISIONS.md` and the range is bumped in CLAUDE.md and AGENTS.md references. Update `docs/ROADMAP.md` (finished step, new step).
8. **Stage by path**: `git status --short`, then `git add <explicit paths>`. Never `git add -A` / `git add .` / `git commit -a` (the hook blocks them; `login.txt` lives in the root). Read the list; anything untracked you did not write stays out.
9. **Commit** as `izcoolpass` (local git config). Message: type(scope): summary, then the attribution trailer. Never force-push, never `--amend` a pushed commit.
10. **Ask the owner** before pushing the branch and before opening the PR. Wait for a yes.
11. After the yes: `git push -u origin <branch>`, `gh pr create` (PR body ends with the attribution line), then `gh pr checks <n>` until CI is green. CI runs every test: a failure outside the groups you ran shows up here. Fix it on the branch, rerun only that file locally, push again.
12. **Report** to the owner: what changed in plain words, what was verified (commands, screens, widths) and what was not, test data created or left, decisions waiting on them, the PR link. The owner merges. Claude never runs `gh pr merge`, and never pushes to `producao` (AGENTS.md).

## What to run

The folder in `tests/integration/` is the group; a new test file goes into the folder of its subject. Several groups in one command:
`npm run test:integration -- tests/integration/core/ tests/integration/counter/`

A change that fits several rows runs all of them. **MAYBE** = run it when the condition is true. Nothing is skipped for good: the PR's CI
always runs everything.

| Change | MUST | MAYBE |
| --- | --- | --- |
| Docs only | nothing | |
| Screen, text, style | step 5 (browser check) | |
| Login, menu, route, redirect, or text on a button, title or message | search `tests/e2e/` for the old URL or text and update it (E2E runs only in CI, and this is its usual failure) | `identity`: the session or access rules changed |
| Counter, card validation, offline | `core` `counter` | `offers`: limits or benefit rules changed |
| Members, dependents, guardians, photos, import, closure | `core` `people` | `signals`: a notice or its recipients changed |
| Institutions, networks, plans, home summaries | `core` `tenancy` | `people`: the member limit or settings changed |
| Offers, partner stores | `core` `offers` | `counter`: what the counter accepts changed |
| Accounts, MFA, impersonation, support, legal, security | `core` `identity` | `people`: access of members changed |
| Notifications, push, statistics, metrics, NPS, history, site | `core` `signals` | |
| Migration, RLS, SQL function, `db/schema` | `core` `infra` and the group that uses it | all groups: a shared function, trigger or policy changed |
| `src/shared/infrastructure/db` | `core` `infra` | all groups: the transaction or session code changed |
| Dependencies, config, env schema | `npm run build` | all groups: `postgres`, `drizzle-orm` or Supabase changed version |

A pure `domain/` or `ui/` change that reaches no SQL needs no integration group: its unit tests are in `verify`.

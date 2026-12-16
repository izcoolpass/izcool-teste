---
name: browser-check
description: Open changed screens of the running local izcool pass app in Chromium at 390 px and 1280 px with the seed logins, take screenshots, and report page errors, horizontal scroll and whether a button is above the fold. Use before any PR that changes UI, and for "it looks wrong" reports.
---

# browser-check

Screenshots caught bugs that 500+ tests missed (a form field silently dropped, a CSS class that did not exist). Do this for every screen a change touches.

## Steps

1. The app must already run on port 3000 (`npm run build` then `npm run start`, or `npm run dev`). This skill builds nothing. If the build fails with `EPERM ... .next`, see "This machine" in CLAUDE.md.
2. Run the script (from the repo root):
   ```
   node scripts/browser-check.mjs --as coordenacao --routes /instituicao,/instituicao/membros --widths 390,1280 --out "$TEMP/bc" --above-fold "Confirmar"
   ```
   - `--as`: `aluno | coordenacao | loja | admin | rede | secretaria | multi | public` (default `public`, no login).
   - `--routes`: comma list of paths. `--widths` default `390,1280`. `--out` is a folder; use the scratchpad or `$TEMP`, never the repo.
   - `--above-fold "<button name>"` checks the accessible name is fully inside the first viewport.
   - `--base` overrides `http://localhost:3000`. Env `CHROMIUM_PATH` overrides the browser (default `%LOCALAPPDATA%\ms-playwright\chromium-1200\chrome-win64\chrome.exe`). Env `LOGIN_FILE` overrides `login.txt`.
3. Exit code 1 means a page error, HTTP >= 400, horizontal scroll or a missing/below-the-fold button. Fix, rerun.
4. Open every PNG with the Read tool and look at it: spacing, truncated text, 44 px targets, status = color + icon + text, one `<h1>`. Report what you saw, not only the exit code.

## Passwords

Seed passwords live in the owner's git-ignored `login.txt` and change on every `npm run db:seed`. The script reads the line for the role's email and uses the first token after it. Never print, copy or commit them. If a role has no password in the file, ask the owner. Wrong passwords repeatedly trip the rate limit (`/muitas-tentativas`).

## Temporary attendant recipe (counter flow)

The counter needs a store attendant with a PIN. Create one for the check, then remove it.

1. Sign in as `loja` (store owner) and add an attendant at `/parceiro/equipe` named `ZZ Temp Check` with a PIN you choose (do this in the browser through the same script style, or by hand; the PIN is stored hashed, so there is no SQL shortcut).
2. Run the counter flow with the `aluno` code from the seed output.
3. Clean up with the `test-data` skill. First look at it:
   ```
   node --env-file=.env.local scripts/test-data.mjs --dry-run --sql "select count(*) from app.partner_staff s where s.display_name = 'ZZ Temp Check'"
   ```
   - No redemption made with it: delete it (`delete from app.partner_staff where display_name = 'ZZ Temp Check'`).
   - It already registered a redemption (`app.redemptions.staff_id` is `ON DELETE RESTRICT`): do not delete history. Suspend it (`update app.partner_staff set status = 'suspended' where display_name = 'ZZ Temp Check'`) and tell the owner the redemption stays.
4. Any other record created only for testing (requests, addresses) follows the same rule: delete, or report.

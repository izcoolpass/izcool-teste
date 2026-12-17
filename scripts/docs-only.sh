#!/usr/bin/env bash
# Exit 0 when everything between two commits is documentation; 1 when there is code, or when it cannot tell.
# CHANGELOG.md counts as code: tests/unit/shared/version.test.ts reads it.
# Used by .github/workflows/ci.yml and, through vercel.json, by Vercel's "ignored build step" (0 = skip the build).
set -uo pipefail

if [ "${1:-}" = "--vercel" ]; then
  # A docs/* branch never needs a preview. Otherwise compare with the last commit Vercel published from this branch,
  # not with the previous commit: a push may carry code first and docs last.
  case "${VERCEL_GIT_COMMIT_REF:-}" in docs/*) exit 0 ;; esac
  base="${VERCEL_GIT_PREVIOUS_SHA:-}"
  [ -n "$base" ] || exit 1
  git cat-file -e "$base^{commit}" 2>/dev/null || git fetch -q --depth=1 origin "$base" || exit 1
  set -- "$base" HEAD
fi

files="$(git diff --name-only --no-renames "${1:?base}" "${2:?head}")" || exit 1
[ -n "$files" ] || exit 0
! grep -qvE '^(docs|SPECKS|\.claude)/|^(AGENTS|CLAUDE|CONTEXT|README)\.md$' <<< "$files"

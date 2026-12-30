#!/bin/sh
# Ships the game to `main` (the live GitHub Pages site) with ONLY the files the game needs.
# Development files (tests/, tools/, HANDOFF.md, PROGRESS.md) live on the v6-wip branch only.
# usage (from v6-wip, after node tools/build-sw.mjs and a commit): sh tools/release.sh "message"
set -e
ROOT=$(cd "$(dirname "$0")/.." && pwd); cd "$ROOT"
MSG=${1:-release}; SRC=$(git rev-parse --short HEAD)
WT=/tmp/driftinf-main; rm -rf "$WT"; git worktree prune
git fetch -q origin main && git worktree add -q -B main "$WT" origin/main
# committed state of HEAD only (uncommitted edits never ship)
(cd "$WT" && git rm -rqf --ignore-unmatch . >/dev/null)
git archive HEAD -- . ":(exclude)tests" ":(exclude)tools" ":(exclude)HANDOFF.md" ":(exclude)PROGRESS.md" | tar -x -C "$WT"
cd "$WT"; git add -A
if git diff --cached --quiet; then echo "nothing to release"; else
  git -c user.name=blueqit -c user.email=364551938+blueqit@users.noreply.github.com commit -q -m "$MSG (v6-wip $SRC)"
  git push -q origin main && echo "released $(git rev-parse --short HEAD)"; fi
cd "$ROOT"; git worktree remove --force "$WT"

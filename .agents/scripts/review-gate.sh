#!/bin/bash
# Review gate for the agent's Stop hook (.devin/hooks.v1.json).
# Blocks the agent from finishing its turn while the working tree has changes that the
# review step (docs/workflow.md REVIEW: `verify-changes` for code/config, `reviewer` for
# docs, .agents/ and *.md) has not covered. The review step runs `--mark` after a review,
# which stores a fingerprint of the reviewed changes in .agents/.review-ok (git-ignored);
# the marker is removed again once the tree is clean.
# Work-log files are left out, so save-progress alone never triggers a review.
# Usage: review-gate.sh          (Stop hook: reads the hook JSON on stdin)
#        review-gate.sh --mark   (after a review: record the current changes as reviewed)
# Portable: bash 3.2 and BSD tools (macOS) as well as GNU tools.
set -euo pipefail
cd "$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
MARK=.agents/.review-ok
EXCLUDE=(':(exclude)docs/work-log.md' ':(exclude)docs/work-log-archive' ":(exclude)$MARK")
# a repo without commits diffs against the empty tree
BASE=HEAD; git rev-parse -q --verify HEAD >/dev/null || BASE=4b825dc642cb6eb9a060e54bf8d69288fbee4904

hash() { if command -v shasum >/dev/null 2>&1; then shasum | cut -d' ' -f1; else sha1sum | cut -d' ' -f1; fi; }

# fingerprint of tracked changes and untracked files (names and contents), work-log excluded
fingerprint() {
  {
    git diff "$BASE" --binary -- . "${EXCLUDE[@]}"
    git ls-files -o --exclude-standard -z -- . "${EXCLUDE[@]}" | while IFS= read -r -d '' f; do
      printf '%s\n' "$f"; cat "$f" 2>/dev/null || true
    done
  } | hash
}

changed() { [ -n "$(git status --porcelain -- . "${EXCLUDE[@]}")" ]; }

case "${1:-}" in
  --mark)
    if changed; then fingerprint > "$MARK"; echo "review recorded"; else rm -f "$MARK"; echo "no changes to record"; fi
    exit 0 ;;
  "") ;;
  *) echo "usage: $0 [--mark]" >&2; exit 1 ;;
esac

input=$(cat || true)
# the hook already blocked once this turn: let the agent stop (prevents a loop)
if printf '%s' "$input" | grep -Eq '"stop_hook_active"[[:space:]]*:[[:space:]]*true'; then exit 0; fi
# clean tree (e.g. after the commit): drop the old marker, nothing to review
changed || { rm -f "$MARK"; exit 0; }
[ -f "$MARK" ] && [ "$(cat "$MARK")" = "$(fingerprint)" ] && exit 0

# code/config changes need verify-changes; docs, .agents/ and *.md changes need the reviewer
step=reviewer
while IFS= read -r line; do
  p=${line:3}; p=${p##* -> }; p=${p#\"}; p=${p%\"}
  case "$p" in docs/*|.agents/*|*.md) ;; *) step=verify-changes ;; esac
done < <(git status --porcelain -- . "${EXCLUDE[@]}")

printf '{"decision": "block", "reason": "The working tree has changes that have not been reviewed. Run the `%s` skill now (docs/workflow.md REVIEW; it ends with .agents/scripts/review-gate.sh --mark), then end with the HANDOFF, including the Review line. If you are only asking the owner a question mid-task (HALT), say so in one line and stop."}\n' "$step"
exit 0

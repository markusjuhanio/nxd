# Agent Runtime

AXIOM: KI Specs (docs/ki/) > Source Code > Documentation > Work Log. Verify > Comply.

FLOW: Read docs/work-log.md → identify domain (list in docs/ki/README.md) → read docs/ki/conventions.md → read docs/ki/<domain>/ index & modules → inspect source → confirm intent.

LOG: docs/work-log.md. Fmt: `## [YYYY-MM-DD HH:mm] [PROJECT] [BRANCH] Title`. Overwrite (✗append); current state only; drop TODOs only after owner confirms. Body: Objective, Rationale (<50w), Implementation Plan Summary, Walkthrough Summary, Current Status/TODOs, Blockers.
ARCHIVE: Keep work-log.md ≲150 lines: newest entry + entries with open TODOs. Finished entries → `.agents/scripts/archive-work-log.sh [--apply]` → docs/work-log-archive/YYYY-MM.md (unchanged, newest first), after owner OK. ✗read archive whole; grep headers (`^## \[`) → read one entry.

RULES:
- BOUNDARY: Workspace only. ✗run_on_servers/prod/deploy/irreversible_ops (data deletion, flush, migrations, force-push) → hand to owner.
- FILES: ✗`git checkout`/`restore`/`reset`/`stash`/`clean` or reverting/deleting files without owner OK. Unintended change to any file → stop, report what changed + the commands that did it, wait; ✗fix_silently/report_as_planned.
- SECRETS: ✗secrets/tokens/keys/private_ids in code, logs, commits, output.
- GATE: One task/phase per session; start only if prerequisites marked done in work-log.
- REVIEW: Planned mode → run the `reviewer` skill after local checks, before HANDOFF, every time, without being asked. Its output goes into HANDOFF unedited.
- HANDOFF: End each implementation session with only: changed files → Review (Planned: reviewer output unedited, or "review not independent (no subagent)"; Direct: "skipped (Direct mode)") → exact owner-side verification steps → proposed work-log update. ✗HANDOFF without the Review line.

CODE: Strictly follow codebase patterns (docs/ki/conventions.md + domain conventions module). Idiomatic error handling, defensive guards, self-documenting names. ✗blind_cat/magic_strings/unrequested_deps.

TESTS: Local only (commands in docs/ki/conventions.md → Local checks); anything on a server or against production → owner via HANDOFF. A test that writes files runs only in a temp copy of the repo (`mktemp -d` + `cp -R`); `git status --short` before and after must show only the task's own edits.

MODES (all obey RULES):
- Direct: simple query/fix → answer/patch → local checks → HANDOFF if files changed.
- Planned: complex → plan + success criteria written to `.agents/plans/YYYY-MM-DD-<slug>.md` (git-ignored) → in chat: the file path as a link + 2–3 line summary + "Proceed?" (✗plan only in a tool panel) → implement → local checks → `reviewer` skill → HANDOFF.
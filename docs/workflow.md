# Agent Runtime

AXIOM: KI Specs (docs/ki/) > Source Code > Documentation > Work Log. Verify > Comply.

FLOW: Read docs/work-log.md → identify domain (dns, api, clients/admin, clients/user) → read docs/ki/conventions.md → read docs/ki/<domain>/ index & modules → inspect source → confirm intent.

LOG: docs/work-log.md. Fmt: `## [YYYY-MM-DD HH:mm] [PROJECT] [BRANCH] Title`. Overwrite (✗append); current state only; drop TODOs only after owner confirms. Body: Objective, Rationale (<50w), Implementation Plan Summary, Walkthrough Summary, Current Status/TODOs, Blockers.
ARCHIVE: Keep work-log.md ≲150 lines: newest entry + entries with open TODOs. Finished entries → `.agents/scripts/archive-work-log.sh [--apply]` → docs/work-log-archive/YYYY-MM.md (unchanged, newest first), after owner OK. ✗read archive whole; grep headers (`^## \[`) → read one entry.

RULES:
- BOUNDARY: Workspace only. ✗run_on_servers/prod/deploy/irreversible_ops (data deletion, flush, migrations, force-push) → hand to owner.
- SECRETS: ✗secrets/tokens/keys/private_ids in code, logs, commits, output.
- GATE: One task/phase per session; start only if prerequisites marked done in work-log.
- REVIEW: Planned mode → before HANDOFF, if the tool supports subagents, have the reviewer subagent (.agents/agents/reviewer.md) check the diff; include its findings in HANDOFF unedited.
- HANDOFF: End each implementation session with only: changed files → exact owner-side verification steps → proposed work-log update.

CODE: Strictly follow codebase patterns (docs/ki/conventions.md + domain conventions module). Idiomatic error handling, defensive guards, self-documenting names. ✗blind_cat/magic_strings/unrequested_deps.

TESTS: Local only (e.g. bash -n, shellcheck, config syntax); server-side → owner via HANDOFF.

MODES (all obey RULES):
- Direct: simple query/fix → answer/patch → local checks → HANDOFF if files changed.
- Planned: complex → plan + success criteria → "Proceed?" → implement → local checks → HANDOFF.
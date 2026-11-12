# Agent Runtime

AXIOM: KI Specs (docs/ki/) > Source Code > Documentation > Work Log. Verify > Comply.

FLOW: Read docs/work-log.md → identify domain (list in docs/ki/README.md) → read docs/ki/conventions.md → read docs/ki/<domain>/ index & modules → inspect source → confirm intent.

LOG: docs/work-log.md. Fmt: `## [YYYY-MM-DD HH:mm] [PROJECT] [BRANCH] Title`. Overwrite (✗append); current state only; drop TODOs only after owner confirms. Body: Objective, Rationale (<50w), Implementation Plan Summary, Walkthrough Summary, Current Status/TODOs, Blockers.
ARCHIVE: Keep work-log.md ≲150 lines: newest entry + entries with open TODOs. Finished entries → `.agents/scripts/archive-work-log.sh [--apply]` → docs/work-log-archive/YYYY-MM.md (unchanged, newest first), after owner OK. ✗read archive whole; grep headers (`^## \[`) → read one entry.

RULES:
- BOUNDARY: Workspace only. ✗run_on_servers/prod/deploy/irreversible_ops (data deletion, flush, migrations, force-push) → hand to owner.
- FILES: ✗`git checkout`/`restore`/`reset`/`stash`/`clean` or reverting/deleting files without owner OK (exception: scratch files a skill tells you to delete, e.g. `verification-findings.md` and the task's `.agents/plans/` file at Finalize). Unintended change to any file → stop, report what changed + the commands that did it, wait; ✗fix_silently/report_as_planned.
- SECRETS: ✗secrets/tokens/keys/private_ids in code, logs, commits, output.
- GATE: One task/phase per session; start only if prerequisites marked done in work-log.
- REVIEW: files changed → after local checks, before HANDOFF, every time, without being asked, run one review step: any change outside `docs/`, `.agents/` and `*.md` → `verify-changes` skill (independent subagent that reads and runs tests; records the result with `save-progress`); only docs, `.agents/` or `*.md` → `reviewer` skill. Its output goes into HANDOFF unedited. Both end with `.agents/scripts/review-gate.sh --mark`; a Stop hook (`.devin/hooks.v1.json` → `review-gate.sh`) blocks finishing while changes are unreviewed.
- COMMIT: commit with exactly the message the owner approved; a changed message → ask again. One question per message.
- HANDOFF: End each implementation session with only: changed files → Review (verify-changes or reviewer output unedited, or "review not independent (no subagent)") → Owner checks: commands the owner runs + expected output, runnable as written (full path for scripts not on PATH, where to run) (✗checks you already ran: those go in one line, "Checked: …") → proposed work-log update. ✗HANDOFF without the Review line.

CODE: Strictly follow codebase patterns (docs/ki/conventions.md + domain conventions module). Idiomatic error handling, defensive guards, self-documenting names. ✗blind_cat/magic_strings/unrequested_deps.
- PLACEMENT: a new file goes next to its closest existing peer (name it in the plan). A new top-level folder or a layout the conventions do not state → ask.
- SOURCE-BOUND: code that checks what other code produces (a test, validator, restore or health check): every expectation cites the producing line (file:line) and keeps its conditions. FAIL only when a cited consumer needs it (a restore step, a caller, a spec line); produced only if something exists and nothing cited needs it → note; may be empty (`|| true`, empty result) → exists only. ✗expect more than the source guarantees. An unverified claim about the producer (what a tool or command does, recalled not read) never lowers a check below what a cited consumer needs: keep the check, put the doubt under Limits; the real run decides.
- COUPLING: new code that copies knowledge from another file (a list of paths, a format, a set of names; e.g. a checker's expected paths taken from the producer's list or the docs' steps) → they must change together: add a line to docs/ki/conventions.md → Repo checklist. Registration files (manifest, links) are not couplings.

TESTS: Local only (commands in docs/ki/conventions.md → Local checks); anything on a server or against production → owner via HANDOFF. A test that writes files runs only in a temp copy of the repo (`mktemp -d` + `cp -R`); `git status --short` before and after must show only the task's own edits; delete the temp copy afterwards (`trap 'rm -rf …' EXIT`).

MODES (all obey RULES). Say the mode in the first reply ("Mode: Direct" or "Mode: Planned").
- Direct: a question, or a change only to comments, typos or docs (no code or config line changes), or the owner wrote "Direct" → answer/patch → local checks → if files changed: review step (REVIEW) → HANDOFF.
- Planned: every code or config change, however small (unless the owner wrote "Direct") → plan in a plan file (sections: files to change; docs to update — every KI module and owner-docs file the change affects per docs/ki/conventions.md → Rules and Owner docs, or "none" + one-line reason; couplings — each file this change copies knowledge from (COUPLING) + the Repo checklist line, or "none" + one-line reason; success criteria; tests; limits — what the change will not check, handle or cover, so the owner can decide; ✗hide a gap by leaving it out) (the tool's own plan mode if it has one; otherwise `.agents/plans/YYYY-MM-DD-<slug>.md`, git-ignored) → in chat: a link to the plan file + 2–3 line summary + "Proceed? (y/n)" → implement → local checks → review step (REVIEW) → HANDOFF.
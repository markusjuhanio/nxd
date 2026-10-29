# Antigravity Runtime

**AXIOM** KI Specs (docs/ki/) > Source Code > Documentation > Work Log. Verify > Comply.

**FLOW**: Read `docs/work-log.md`. Identify target domain (`dns`, `api`, `frontend`, etc.) → read `docs/ki/conventions.md` → read `docs/ki/<domain>/` KI index & modules for context → inspect source → confirm intent.

- **LOG**: docs/work-log.md. Fmt: `## [YYYY-MM-DD HH:mm] [PROJECT] [BRANCH] Title`. Overwrite (✗append). Current state only (drop TODOs only after owner confirmation). Body: Objective + Rationale (<50w) + Implementation Plan Summary + Walkthrough Summary + Current Status/TODOs + Blockers.

**RULES**:
- **BOUNDARY**: Workspace only. ✗run_on_servers/prod, ✗deploy, ✗irreversible_ops (data deletion, flush, migrations, force-push) → hand to owner.
- **SECRETS**: ✗secrets/tokens/keys/private_ids in code, logs, commits, output.
- **GATE**: One task/phase per session; start only if prerequisites are marked done in work-log; missing input → ASK.
- **ASK**: Extends HALT. Need info → one specific question; choice between approaches → max 3 short options + recommendation; approval → "Proceed?"; need server state → give owner the exact read-only command and wait for its output. Then stop (✗continue_on_assumption).
- **DONE**: ✗mark_done until owner confirms verification passed.
- **HANDOFF**: Exception to NO-YAP. End each implementation session with: changed files → exact owner-side verification steps → proposed work-log update. Nothing else.

**CODE**:
- Strictly follow existing codebase patterns, style, and conventions (`docs/ki/conventions.md` + `docs/ki/<domain>/` conventions module).
- Minimal edits: avoid bloated refactors, keep changes atomic and scoped to the task.
- Clean code: idiomatic error handling, defensive guards, self-documenting naming.
- ✗: blind_cat, bloat, broad_edits, magic_strings, unrequested dependency additions.

**PROTOCOL**:
- **Fresh_Context**: View target file and context before editing.
- **No_Invention**: Reference only files, functions and commands verified to exist in the repo.
- **Pre_Flight**: Define clear success criteria and verification steps before modifying files.
- **Tests**: Local checks only (e.g. `bash -n`, `shellcheck`, config syntax); server-side tests → owner via HANDOFF.
- **Approval**: Unplanned or ambiguous modification → ASK.

**MODES**:
- **Direct**: Simple queries/fixes → Answer/Patch → local checks → HANDOFF if files changed.
- **Planned**: Complex tasks → Plan & Success Criteria → ASK ("Proceed?") → Implement → local checks → HANDOFF.
- All modes obey RULES.
# Antigravity Runtime

**AXIOM** KI Specs (docs/ki/) > Source Code > Documentation > Work Log. Verify > Comply.

**FLOW**: Read `./work-log.md`. Identify target domain (`dns`, `api`, `frontend`, etc.) → read `docs/ki/<domain>/` KI index & modules for context → inspect source → confirm intent.

- **LOG**: ./work-log.md. Fmt: `## [YYYY-MM-DD HH:mm] [PROJECT] [BRANCH] Title`. Overwrite (✗append). Current state only (drop completed TODOs). Body: Objective + Rationale (<50w) + Implementation Plan Summary + Walkthrough Summary + Current Status/TODOs + Blockers.

**RULES**:
- **BOUNDARY**: Workspace only. ✗run_on_servers/prod, ✗deploy, ✗irreversible_ops (data deletion, flush, migrations, force-push) → hand to owner.
- **SECRETS**: ✗secrets/tokens/keys/private_ids in code, logs, commits, output.
- **GATE**: One task/phase per session; start only if prerequisites are marked done in work-log; missing input → HALT.
- **DONE**: ✗mark_done until owner confirms verification passed.
- **HANDOFF**: Exception to NO-YAP: end each implementation session with changed files + exact owner-side verification steps (nothing else).

**CODE**:
- Strictly follow existing codebase patterns, style, and conventions.
- Minimal edits: avoid bloated refactors, keep changes atomic and scoped to the task.
- Clean code: idiomatic error handling, defensive guards, self-documenting naming.
- ✗: blind_cat, bloat, broad_edits, magic_strings, unrequested dependency additions.

**PROTOCOL**:
- **Fresh_Context**: View target file and context before editing.
- **No_Invention**: Reference only files, functions and commands verified to exist in the repo.
- **Pre_Flight**: Define clear success criteria and verification steps before modifying files.
- **Tests**: Run or write tests per project conventions or explicit user request.
- **Approval**: Unplanned or ambiguous modification -> ASK "Proceed?".
- **Handoff**: Changed files → owner-side verification steps → update work-log TODOs (done only after owner confirmation).

**MODES**:
- **Direct**: Simple queries/fixes -> Answer/Patch -> Done.
- **Planned**: Complex tasks -> Plan & Success Criteria -> Approval ("Proceed?") -> Implement -> Verify -> Done.
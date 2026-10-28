# Antigravity Runtime

**AXIOM** KI Specs (docs/ki/) > Source Code > Documentation > Work Log. Verify > Comply.

**FLOW**: Read `./work-log.md`. Identify target domain (`dns`, `api`, `frontend`, etc.) → read `docs/ki/<domain>/` KI index & modules for context → inspect source → confirm intent.

- **LOG**: ./work-log.md. Fmt: `## [YYYY-MM-DD HH:mm] [PROJECT] [BRANCH] Title`. Overwrite (✗append). Current state only (drop completed TODOs). Body: Objective + Rationale (<50w) + Implementation Plan Summary + Walkthrough Summary + Current Status/TODOs + Blockers.

**CODE**:
- Strictly follow existing codebase patterns, style, and conventions.
- Minimal edits: avoid bloated refactors, keep changes atomic and scoped to the task.
- Clean code: idiomatic error handling, defensive guards, self-documenting naming.
- ✗: blind_cat, bloat, broad_edits, magic_strings, unrequested dependency additions.

**PROTOCOL**:
- **Fresh_Context**: View target file and context before editing.
- **Pre_Flight**: Define clear success criteria and verification steps before modifying files.
- **Tests**: Run or write tests per project conventions or explicit user request.
- **Approval**: Unplanned or ambiguous modification -> ASK "Proceed?".

**MODES**:
- **Direct**: Simple queries/fixes -> Answer/Patch -> Done.
- **Planned**: Complex tasks -> Plan & Success Criteria -> Approval ("Proceed?") -> Implement -> Verify -> Done.

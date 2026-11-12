---
name: sync-kis
description: >-
  Audit codebase and synchronize Knowledge Items (docs/ki/) specs, domain indexes,
  and architecture references. Use when syncing documentation with codebase changes,
  generating KIs for a new domain, or running `/sync-kis`.
---

# Knowledge Items Sync (`/sync-kis`)

Audits the codebase and synchronizes domain specifications in `docs/ki/` according to the core axiom: `KI Specs (docs/ki/) > Source Code > Documentation > Work Log`.

## Execution Workflow

### 1. Discovery & Scope Detection

1. Inspect root directories to identify domain scopes:
   - Domains and their status (Active, Planned) are listed in `docs/ki/README.md` and `docs/ki/conventions.md` → Project (code folder -> KI folder)
   - RULE: the KI tree mirrors the code tree; each code domain gets its own KI folder `docs/ki/<domain>/` with the same structure (README index + numbered modules)
2. Read Work Log & History (`docs/work-log.md`):
   - Parse the complete content of `docs/work-log.md` (all entries, objectives, implementation plans, and TODOs).
   - Finished entries are in `docs/work-log-archive/`; do not read them whole. If the git history points to an archived task, list headers (`grep -n '^## \[' docs/work-log-archive/*.md`) and read only that entry.
   - Inspect git log history and diffs for `docs/work-log.md` (`git log -p -n 5 docs/work-log.md`) to capture recently completed milestones and changes across commits.
   - Infer intentional architecture modifications, upcoming components, or operational changes recorded across work-log history.
   - RULE: the work log explains intent; it is not a source of facts. A KI states only what the code does now (file:line read this session). Planned work appears only as `Planned` in the domain index, never as current behavior.
3. Determine diffs:
   - Run `git status --short`, `git diff --name-only`, and recent `git log --stat` to locate modified infrastructure, scripts, configs, or routes.
   - Cross-reference git changes with work-log rationale to understand the intent behind code edits.
   - For newly introduced domain folders lacking a corresponding `docs/ki/<domain>/`, flag for new domain initialization.
4. Per-domain scan:
   - If changes touch 2+ domains and the tool supports subagents, start one read-only exploration subagent (in Devin: `subagent_explore`) per affected domain, in parallel. Give each: the domain's KI folder, the `related_files` from its KI frontmatter, and the changed files in that domain. Ask it to return, per KI module: changed files, what behavior changed (file:line), and KI statements the code now contradicts (quote the KI line + file:line).
   - Subagent results are leads, not facts: read every cited line yourself before editing a KI.
   - One domain, or no subagent support: do the scan directly.

### 2. Format & Token Optimization Rules

All KI markdown documents must strictly obey the following formatting standards:

1. **YAML Frontmatter**:
   ```yaml
   ---
   id: KI-<DOMAIN>-<NUMBER or INDEX>
   domain: <domain>
   category: <architecture|data-model|security|operations|monitoring|conventions|overview>
   tags: [<tag1>, <tag2>]
   related_files:
     - <relative/path/to/source>
   invariants: # when applicable
     key: value
   ---
   ```
2. **Dense & Token-Efficient Structure**:
   - Use compact Markdown tables for mappings, matrix specs, port allocations, and schemas.
   - Use linear pipelines (`A ---> B ---> C`) instead of multi-line boxy ASCII art.
   - Use explicit constraint directives:
     - `RULE:`
     - `LIMIT:`
     - `INVARIANT:`
   - Omit narrative filler, conversational prose, and redundant explanatory text.
3. **Edits**: change only lines the code contradicts; do not rewrite modules that are still correct. Before adding a statement, grep `docs/ki/` for it and extend the existing line instead of adding a duplicate.
4. **Secrets**: never write secrets or private data (`docs/ki/conventions.md` → Secrets); use invented examples.
5. **Mismatch is not always drift**: when the code contradicts a KI line, find the commit that changed the code (`git log -p -- <file>`). Intentional change (commit subject or work log says so) → update the KI. No sign of intent, or the code breaks a `RULE:` / `INVARIANT:` / `LIMIT:` → do not edit the KI; report it as a possible bug (KI line + file:line) and wait for the owner. KIs outrank code, so a wrong KI edit turns a bug into the spec.
6. **External software** (servers, frameworks and libraries the project runs on): write its behavior, order of operations or defaults only from the repo's config/source or its official docs read this session, never from memory. Use the names and terms of the installed versions.

### 3. Module Breakdown per Domain

Every domain folder (`docs/ki/<domain>/`) must contain:

- `README.md`:
  - Domain metadata (`KI-<DOMAIN>-INDEX`).
  - High-level overview and topology.
  - Component interconnect matrix.
  - Knowledge Module Registry table linking each module file.
  - Action Guards: every `RULE:` / `✗` in the modules that forbids or limits a command or action, one line each naming the module. Agents read the index on every task but only the modules a task touches, so a guard missing here is missed.
- Domain Modules (only the ones that apply; keep the numbering, fit the file name to the domain):
  - `01-architecture-and-flow.md`: Runtime environment, components and services, request or data lifecycles.
  - `02-data-model.md`: Entity schemas, invariants, validation rules, state persistence.
  - `03-security.md`: Trust boundaries, authentication and authorization, secrets handling, network exposure and hardening.
  - `04-operations-and-deploy.md`: Build and deployment pipeline, configuration, rollbacks, backups, recovery.
  - `05-monitoring-and-troubleshooting.md`: Observability, diagnostics, known failure modes, CLI and tool reference.
  - `06-conventions.md`: Code conventions of this domain (extends `docs/ki/conventions.md`).

### 4. Master Index & Work Log Maintenance

1. **Master Index Sync**:
   - Check [`docs/ki/README.md`](../../../docs/ki/README.md).
   - If a new domain is introduced or status changes (e.g., Planned -> Active), update the domain directory link and summary.
2. **Work Log Update**:
   - Update [`docs/work-log.md`](../../../docs/work-log.md) to the current state format per [`docs/workflow.md`](../../../docs/workflow.md) by following the save-progress skill (new entry at the top, archive step 6). Never delete entries or open `[ ]` items.
   - Always log the sync, also when the result is "no drift": the next sync takes its base commit from the newest sync entry. Write the base and the audited head commit in the entry (e.g. "audited `8f9b0d3`..`bf1b200`").
   - With no KI changes, use the save-progress one-commit finish.

### 5. Check & Report

1. Re-read every changed KI line next to the code line it describes; `git diff docs/ki/` contains only intended changes; no secrets (grep the diff for long hex strings).
2. Report, without pasting the KIs: one line per changed KI statement with its source (`file:line`), possible bugs from rule 5, and Unverified items with how the owner can check them. "No drift" is a valid result.
3. Propose a commit message and wait for the owner (`docs/ki/conventions.md` → Git).

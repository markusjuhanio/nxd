---
name: sync-kis
description: >-
  Audit codebase and synchronize Knowledge Items (docs/ki/) specs, domain indexes,
  and architecture references. Use when syncing documentation with codebase changes,
  generating new domain KIs (e.g. api, frontend), or running `/sync-kis`.
---

# Knowledge Items Sync (`/sync-kis`)

Audits the codebase and synchronizes domain specifications in `docs/ki/` according to the core axiom: `KI Specs (docs/ki/) > Source Code > Documentation > Work Log`.

## Execution Workflow

### 1. Discovery & Scope Detection

1. Inspect root directories to identify domain scopes:
   - Existing: `dns/` -> `docs/ki/dns/`
   - Planned: `api/` -> `docs/ki/api/`, `clients/admin/` -> `docs/ki/clients/admin/`, `clients/user/` -> `docs/ki/clients/user/`
   - RULE: the KI tree mirrors the code tree; each code domain gets its own KI folder with the same structure as `docs/ki/dns/` (README index + numbered modules)
2. Read Work Log & History (`docs/work-log.md`):
   - Parse the complete content of `docs/work-log.md` (all entries, objectives, implementation plans, and TODOs).
   - Finished entries are in `docs/work-log-archive/`; do not read them whole. If the git history points to an archived task, list headers (`grep -n '^## \[' docs/work-log-archive/*.md`) and read only that entry.
   - Inspect git log history and diffs for `docs/work-log.md` (`git log -p -n 5 docs/work-log.md`) to capture recently completed milestones and changes across commits.
   - Infer intentional architecture modifications, upcoming components, or operational changes recorded across work-log history.
3. Determine diffs:
   - Run `git status --short`, `git diff --name-only`, and recent `git log --stat` to locate modified infrastructure, scripts, configs, or routes.
   - Cross-reference git changes with work-log rationale to understand the intent behind code edits.
   - For newly introduced domain folders lacking a corresponding `docs/ki/<domain>/`, flag for new domain initialization.
4. Per-domain scan:
   - If changes touch 2+ domains and the tool supports subagents, start one `subagent_explore` per affected domain, in parallel. Give each: the domain's KI folder, the `related_files` from its KI frontmatter, and the changed files in that domain. Ask it to return, per KI module: changed files, what behavior changed (file:line), and KI statements the code now contradicts (quote the KI line + file:line).
   - Subagent results are leads, not facts: read every cited line yourself before editing a KI.
   - One domain, or no subagent support: do the scan directly.

### 2. Format & Token Optimization Rules

All KI markdown documents must strictly obey the following formatting standards:

1. **YAML Frontmatter**:
   ```yaml
   ---
   id: KI-<DOMAIN>-<NUMBER or INDEX>
   domain: <domain>
   category: <architecture|data-model|security|operations|monitoring|overview>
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

### 3. Module Breakdown per Domain

Every domain folder (`docs/ki/<domain>/`) must contain:

- `README.md`:
  - Domain metadata (`KI-<DOMAIN>-INDEX`).
  - High-level overview and topology.
  - Component interconnect matrix.
  - Knowledge Module Registry table linking each module file.
- Domain Modules (as applicable):
  - `01-architecture-and-flow.md`: Runtime environment, network ports, service topology, query/request lifecycles.
  - `02-profiles-and-filtering.md` (or Data Model): Entity schemas, invariants, validation rules, state persistence.
  - `03-security-and-networking.md`: Firewall/isolation boundaries, sandboxing, certificates, TLS/network hardening.
  - `04-operations-and-deploy.md`: Deployment pipelines, declarative symlinks, rollbacks, backups, disaster recovery.
  - `05-monitoring-and-cli.md`: Observability, diagnostics, alarm conditions, triage runbooks, CLI reference.

### 4. Master Index & Work Log Maintenance

1. **Master Index Sync**:
   - Check [`docs/ki/README.md`](../../../docs/ki/README.md).
   - If a new domain is introduced or status changes (e.g., Planned -> Active), update the domain directory link and summary.
2. **Work Log Update**:
   - Update [`docs/work-log.md`](../../../docs/work-log.md) overwriting with the current state format per [`docs/workflow.md`](../../../docs/workflow.md); archive finished entries as in the save-progress skill (step 6).


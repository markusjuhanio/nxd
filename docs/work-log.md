## [2026-11-19 18:45] [nxd] [main] sqlite store + data-import (roadmap 2a) — implemented, pending commit + owner server test

**Objective & Rationale**: Roadmap item 2 task (a) per the approved plan: `node:sqlite` store at `/var/lib/nxd/data.sqlite` holding the four business-data files, plus `data-import` (dry run / `apply`) that imports them and regenerates `users.lua`/`limits.lua`/`debug.lua` byte-exact for dnsdist. Lua files stay the runtime format until task (b).

**Implementation Plan Summary**:
- Plan approved 2026-11-19 after 2 review rounds (5 findings r1 fixed, r2 clean): [plan](file:///Users/markus/nxd/.agents/plans/2026-11-19-sqlite-store.md); reports in `.agents/reports/plan-review-sqlite-store*.md`.
- `core/store/`: `db.ts` (openStore/withStore, WAL+FK+busy timeout, replaceStoreRows/loadStoreRows), `import.ts` (strict parsers, missing file → empty set), `render.ts` (byte-exact renderers + renderChecked re-parse/compare), `publish.ts` (validate-all-then-write; identical untouched, changed → atomicRewrite, missing → installAs 640 root:_dnsdist).
- `data-import [apply]` command (dry run on `:memory:` store; apply writes db + files in one `BEGIN IMMEDIATE`), `ctx.dataDb`, links + command-list registration, tests/helpers fixture.

**Walkthrough Summary**:
- Implemented all modules + command + 5 test files; `withStore` busy error initially escaped unwrapped (BEGIN IMMEDIATE outside try) — fixed; sqlite null-prototype rows needed plain-object conversion in tests.
- Review #1: 2 low findings — `statsOff` misread a `, stats=false` inside a value (fixed: `m[8] === ', stats=false'` + regression test) and a KI line saying "the four `data/*.lua` files" while `data/` holds five (fixed: named explicitly). Review #2: no findings.
- KIs, Finnish owner docs (`01-manual.md`, `02-reference.md` command + state tables), roadmap mark and `.prettierignore` (`.devin/`) updated; owner-docs report at `.agents/reports/owner-docs-sqlite-store.md`.

**Evidence**:
- Verified: `npm run check` — tsc/eslint/prettier clean, `node --test tests/` 488/488 (this session).
- Verified: change review round 2 — no findings (`.agents/reports/verification-findings.md`).
- Unverified: real `/var/lib/nxd/data.sqlite` creation and dnsdist behavior on the owner server — plan "Test it yourself" steps pending after deploy.

**Execution Rules**: task (b) scope stays out (no SQLite-authoritative readers/writers, no backup, no file-check change, no audit log); runtime code uses `node:` built-ins only; generated Lua validated before any write.

**Current Status / TODOs**:
- [x] core/store modules + strict parsers + renderers + publish path
- [x] `data-import` command, registration, `ctx.dataDb`, test fixtures
- [x] Tests (db/import/render/publish/command), `npm run check` green
- [x] KIs, owner docs, roadmap; change review clean (2 rounds)
- [ ] Commit + push (owner approval per workflow)
- [ ] Owner server test: deploy → file-check accept → check → `data-import` dry run → `data-import apply` → verify db mode/owner → file-check + check

**Blockers**: None

**Files Modified**: `core/store/{db,import,render,publish}.ts` (new), `commands/system/data-import.ts` (new), `core/runtime/context.ts`, `core/system/commands.ts`, `server/links`, `.prettierignore`, `tests/helpers.ts`, `tests/core/system/commands.test.ts`, `tests/core/store/*.test.ts` + `tests/commands/system/data-import.test.ts` (new), `docs/ki/{conventions.md,core/01-shared-core.md,core/README.md,server/02-profiles-and-filtering.md,server/05-monitoring-and-cli.md,server/06-conventions.md}`, `docs/manual/{01-manual.md,02-reference.md}`, `docs/plans/roadmap.md`, `docs/work-log.md` (this entry)
**Plan**: [`.agents/plans/2026-11-19-sqlite-store.md`](file:///Users/markus/nxd/.agents/plans/2026-11-19-sqlite-store.md)
**Git Context**: uncommitted working tree on `main`; no commits yet this task

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-11-19 16:20] [nxd] [main] Data-source decision recorded — SQLite + generated Lua (roadmap item 2)

**Objective & Rationale**: Roadmap item 2's Fusion decision report (`.agents/reports/decision-data-source.md`) reviewed, moved to `docs/plans/decisions/2026-11-19-data-source.md` and committed with the roadmap update. Owner decided option 3: `node:sqlite` holds the DNS data, `users.lua`/`limits.lua`/`debug.lua` are generated for dnsdist — B2B target, cheapest before any customer, Phase 2 needs relations and transactions. Owner also required generated `.lua` files be validated before replacing the old one and written atomically (dnsdist silently keeps old data on a failed load); the report's option-3 text did not spell this out — recorded as an implementation requirement.

**Implementation Plan Summary**:
- None — docs-only decision record (Direct mode).

**Walkthrough Summary**:
- Spot-checked the report's load-bearing claims (`dnsdist.conf:24-31` silent keep-old, `:148-155` third-tick refresh, `fsx.ts:76-95` atomicRewrite, `conventions.md:107` stale "external" line) — all hold.
- Coverage check the owner asked for: the report did not cover validation-before-replace or atomic write for option 3 — added as a decided requirement (decision doc, roadmap task a).
- Recorded the decision (option 3 + reason) in the doc's "In short" and marked open question 1 decided.
- Updated `docs/plans/roadmap.md`: item 2 links the decision with option-3 implementation tasks (a)–(c); item 6 got the two-databases and file-check notes; model-tag line narrowed to item 3.
- Change review #1: 1 low finding (KI/checklist coupling belonged in task b) — fixed; #2: no findings.
- Owner answered questions 2–4 (2026-11-19): no hand edits; two databases confirmed; file-check decision taken now — file-check stops watching `data/*.lua`, `check` verifies generated files against the database, every data write logged to `/var/lib/admin-audit/`. Recorded in the decision doc and roadmap item 2 task b + item 6 note.

**Evidence**:
- Verified: spot-checked report claims — `server/dnsdist/dnsdist.conf:24-31` (`load()`/`pcall` failure returns silently, old data kept), `:148-155` (`maintenance()` refreshes the four files every third tick), `core/runtime/fsx.ts:76-95` (`atomicRewrite` temp+rename keeping owner/mode), `docs/ki/conventions.md:107` (Lua readers called "external to the repo" though they are in `dnsdist.conf:32-47`).
- Verified: change review — round 2 no findings (`.agents/reports/review-data-source-decision-r2.md`).
- Unverified: the report's remaining claims were reviewed as a Fusion draft, not re-verified line by line. `node:sqlite` on mini is unchecked — recorded as a prerequisite in roadmap item 2.

**Current Status / TODOs**:
- [x] Review report, record owner decision (option 3 + reason + validate/atomic requirement), move into `docs/plans/decisions/`
- [x] Roadmap item 2 implementation tasks + item 6 notes
- [x] Change review (2 rounds, clean)
- Continues as roadmap item 2 tasks (a)–(c), each its own Planned task; all decision-doc questions answered.

**Blockers**: None

**Files Modified**: `docs/plans/decisions/2026-11-19-data-source.md` (new), `docs/plans/roadmap.md`, `docs/work-log.md` (this entry)
**Plan**: None
**Git Context**: `835e580` record data-source decision: sqlite store, generated lua; this commit records the owner's answers

**Verification Status**: Reviewed (docs) - no open findings
**Pushed**: With this commit
**Deployed**: Not needed
**Status**: Done

## [2026-11-19 15:17] [nxd] [main] core/commands split 5b-4 updaters — done

**Objective & Rationale**: Roadmap step 5b-4: convert `ovh-dyn`, `update-caddy`, `sync-dnsdist-cert`, `safesearch-update` to the typed core/commands shape; folds `execCode` copies (update-caddy, sync-dnsdist-cert), `installAs` create-case (sync-dnsdist-cert → new `installOwned`), `sedValues` copy (update-check). `update-check` stays the last alias (shared with `check`) — the command migration is finished.

**Implementation Plan Summary**:
- Plan approved 2026-11-19 after 3 review rounds (5 findings r1, 2 low r2, r3 clean): [plan](file:///Users/markus/nxd/.agents/plans/2026-11-19-s5b4-updaters.md); reports in `.agents/reports/plan-review-s5b4-updaters*.md`.
- New `ctx.dynFetch` hook for ovh-dyn fetch injection; `updateCaddy` gets `{buildOnly, emit}` + `'built'|'installed'|'failed'`; safesearch resolve failure moves stdout→stderr; ExecError stderr line appears on update-caddy/sync-dnsdist-cert child-failure paths (same delta as earlier steps).

**Walkthrough Summary**:
- Implemented all four conversions plus `installOwned`/`installAs` in `core/dnsdist/dnsdist.ts`, the `sedValues` dedup into `core/runtime/config.ts` and `ctx.dynFetch` in `core/runtime/context.ts`; rewrote the four core tests, added four `runMain` command tests, delegation pairs 5→1; KI docs updated.
- `npm run check` green; change review #1 no findings; committed `cf16b5b`, pushed; owner deployed on mini and ran all six "Test it yourself" steps — all pass.

**Evidence**:
- Verified: plan review round 3 — no findings ([report](file:///Users/markus/nxd/.agents/reports/plan-review-s5b4-updaters-r3.md)).
- Verified: `npm run check` — tsc/eslint clean, prettier clean on changed files (only pre-existing git-ignored `.devin/config.local.json` warns), `node --test tests/` 462/462.
- Verified: change review #1 — no findings ([report](file:///Users/markus/nxd/.agents/reports/verification-findings.md)).
- Verified: owner on mini — `deploy` → `deployed cf16b5b`, `deploy status` in sync, `file-check accept` baseline saved (308 entries); `sudo ovh-dyn.ts` → `ovh dynhost ok: nochg …` exit 0; `sudo update-caddy --build-only` → old/new version + `build ok, not installed`; `sudo sync-dnsdist-cert` → synced line and `check` all OK; `sudo safesearch-update.ts` → `no change`.

**Current Status / TODOs**:
- [x] Implement the approved plan (`.agents/plans/2026-11-19-s5b4-updaters.md`)
- [x] `npm run check` green
- [x] Change review
- [x] Commit and push (`cf16b5b`)
- [x] Owner deploys on mini + "Test it yourself" steps

**Blockers**: None

**Files Modified**: `commands/system/{ovh-dyn,safesearch-update,sync-dnsdist-cert,update-caddy}.ts`, `core/{dnsdist/dnsdist,runtime/config,runtime/context,system/ovh-dyn,system/safesearch-update,system/sync-dnsdist-cert,system/update-caddy,system/update-check}.ts`, `tests/commands/delegation.test.ts`, `tests/core/system/{ovh-dyn,safesearch-update,sync-dnsdist-cert,update-caddy}.test.ts`, new `tests/commands/system/{ovh-dyn,safesearch-update,sync-dnsdist-cert,update-caddy}.test.ts`, `docs/ki/{core/01-shared-core,server/06-conventions}.md`, `docs/plans/roadmap.md`, `docs/work-log.md` (this entry)
**Plan**: `.agents/plans/2026-11-19-s5b4-updaters.md`
**Git Context**: `cf16b5b` implement core/commands split step 5b-4, pushed

**Verification Status**: Verified - No Issues
**Pushed**: Yes (cf16b5b)
**Deployed**: Yes (cf16b5b — owner `deploy`/`deploy status` output on mini)
**Status**: Done

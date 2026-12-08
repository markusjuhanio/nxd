## [2026-12-08 15:45] [nxd] [main] store per-table split + drop legacy migration

**Objective & Rationale**: owner request — `core/store/db.ts` is hard to navigate; remove the legacy account/user-split migration and regroup the store so each table's shape and read/write functions live in one file.

**Implementation Plan Summary**:
- Plan: [store-per-table-split.md](file:///Users/markus/nxd/.agents/plans/store-per-table-split.md) — owner pre-approved implementation once plan checked; plan review 3 rounds clean (5+2 findings fixed).
- Commit 1: delete `migrateLegacyStore`/`splitLegacyUser`/fixups from `db.ts`; small `isPreSplitStoreShape` guard refuses pre-split stores (shared with `restore-test`).
- Commit 2: new `core/store/{guards,schema,rows}.ts` + `core/store/tables/*.ts` (one file per table); `entities.ts`/`catalog.ts` deleted; ~55 importers path-only; KI docs updated.

**Walkthrough Summary**:
- Surveyed db.ts/entities.ts/catalog.ts, all importers, tests, restore.ts, backups retention, manifest deploy coverage, and every doc reference (scout).
- Plan review round 1: 5 findings (email-leaking verify command, missing guard test, restore-test false-PASS, stale references, owner-part wording) — all fixed; round 2: 2 low (verify count semantics, WAL-pragma ordering) — fixed; round 3 clean.
- Implemented: migration removed from db.ts, `isPreSplitStoreShape` guard refuses pre-split stores before the WAL pragma; store split into `core/store/{guards,schema,rows}.ts` + `core/store/tables/*.ts` (one file per table); `entities.ts`/`catalog.ts` deleted; 56 files' imports repointed (worker); `restore-test` shares the detector and FAILs pre-split snapshots; KI docs + Finnish owner-doc clause updated.

**Evidence**:
- Verified: plan review rounds clean — `.agents/reports/plan-review-store-split.md` this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: split commit `e6b20ad` ancestor of deployed `aa1611e`; backups prune at 7 days (`core/system/backups.ts:324`); `server/manifest` copies `core/` whole — file reads + git log this session.
- Verified: `npm run check` green — typecheck, eslint, prettier, 764/764 tests (`node --test tests/`) this session.
- Verified: change review #2 no findings — `.agents/reports/verification-findings.md` this session (#1 had 1 low Finnish-grammar finding, fixed).

**Execution Rules**:
- Two commits as planned; SQL moved verbatim, import paths only elsewhere; Finnish for the owner-docs clause.

**Current Status / TODOs**:
- [x] survey + plan + plan review
- [x] commit 1 content: legacy migration removed + guard + guard test
- [x] commit 2 content: per-table module split + import sweep + docs
- [x] `npm run check` green
- [x] change review + handoff
- [x] owner: commit messages approved, deployed `eab7126`, `show-accounts | grep -c '^  '` → 1, `file-check accept` + `check` all green — owner output this session

**Blockers**: None

**Files Modified**: core/store/{db,schema,guards,rows,publish}.ts, core/store/tables/*.ts (new), core/store/{entities,catalog}.ts (deleted), core/system/restore.ts, ~50 import-path-only files under core/commands/tests, tests/helpers.ts, docs/ki/{conventions.md,core/01-shared-core.md,server/02,server/05}, docs/manual/05-recovery.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/store-per-table-split.md
**Git Context**: `eab7126` split store into per-table modules (head)
**Cycle**: Started 2026-12-08 15:00; Finished 2026-12-08 17:57; Plan rounds 3; Change rounds 2; Owner steps 1/1

**Verification Status**: Verified
**Pushed**: Yes
**Deployed**: Yes — `eab7126` on mini, `check` all green (owner output this session)
**Status**: Done

## [2026-12-08 14:43] [nxd] [main] remove scam scanner

**Objective & Rationale**: owner request — remove the private scam scanner totally; it costs Devin API money per scan and is not needed now.

**Implementation Plan Summary**:
- Plan: [remove-scam-scanner.md](file:///Users/markus/nxd/.agents/plans/remove-scam-scanner.md) — owner said start when checks pass; plan review round 1 fixed 2 low findings, round 2 clean.
- Deletes `core/scamwatch/` (9 modules), `core/lists/{entries,host}.ts`, six `commands/checks/scan-*` files, ten scan test files; edits check/check-all output, store schema (`scan_entries` table + legacy migration), blocklist merge, jobs/command-list/restore, context fields, `server/links` + `server/cron/nxd`, KI docs, README, roadmap item 6, features.md, Finnish manual.
- `scan_entries` table stays as dead data in existing `data.sqlite` (no DROP migration); `/var/lib/nxd-scan/` + `/etc/devin-api.env` stay on the server (optional owner delete).

**Walkthrough Summary**:
- Surveyed via three scouts (docs inventory, test inventory, runtime survey) + parent reads of every coupling point.
- Finnish owner docs already updated by a worker chunk; code/test/KI edits in progress.

**Evidence**:
- Verified: plan approved to proceed — owner message "start implementation when all is checked and ok" this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: plan review round 2 no findings — `.agents/reports/plan-review-remove-scam-scanner.md`.

**Execution Rules**:
- Follow the plan file; Finnish owner docs per conventions.md + finnish-style.

**Current Status / TODOs**:
- [x] survey + plan + plan review
- [ ] implement removal (code, tests, server config, KI docs)
- [ ] `npm run check` green
- [ ] change review + handoff
- [ ] owner deploy verification on mini

**Blockers**: None

**Files Modified**: docs/manual/{01-manual,02-reference,03-troubleshooting,05-recovery}.md (worker chunk), docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/remove-scam-scanner.md
**Git Context**: `aa1611e` clarify scamwatch helper names (head)
**Cycle**: Started 2026-12-08 14:30; Finished -; Plan rounds 2; Change rounds -; Owner steps -/-

**Verification Status**: Not Verified
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-03 10:01] [nxd] [main] api account-route tests

**Objective & Rationale**: cover the two new account endpoints (`getAccountUsers`, `getAccountUser`) and the api-ctl `getUser`/`getUsers` actions with tests; fix the stale `getAccountById` name in `ctl.test.ts` that breaks typecheck; then an independent change review of the owner's route commits.

**Implementation Plan Summary**:
- Plan: [api-route-tests.md](file:///Users/markus/nxd/.agents/plans/api-route-tests.md) — approved by owner 2026-12-03 (Medium); deviated once: the runner seam was built then reverted on the owner's call.
- Route tests gain the missing userName pattern rejections; api-ctl tests gain `getUser`/`getUsers` cases; `ctl.test.ts` stale action name fixed.
- `docs/ki/conventions.md` gained a rule: no test seams in `api/` code (owner request).

**Walkthrough Summary**:
- First built an optional `runner` register opt so route tests could fake the `ctl()` sudo spawn; the owner rejected test code in production files — reverted `accountRoutes.ts` fully, kept only schema-rejection route tests.
- `accountRoutes.test.ts` gained 2 userName pattern tests (valid accountId, invalid userName → 400).
- `api-ctl.test.ts` gained 6 tests for `getUser`/`getUsers`; `ctl.test.ts` stale `getAccountById` renamed to `getAccount` (was breaking typecheck).
- `npm run check` green after the revert: typecheck, lint, prettier, 854 tests.

**Evidence**:
- Verified: plan approved — owner answer this session.
- Verified: `tsc --noEmit` failed on `tests/api/server/ctl.test.ts` before the fix — command output this session.
- Verified: focused route/ctl/api-ctl tests 27/27 pass; `npm run check` green — command output this session.

**Execution Rules**:
- Follow the plan file; change review before HANDOFF.

**Current Status / TODOs**:
- [x] implement plan
- [x] `npm run check` green
- [x] change review — 3 findings (1 high, 1 medium, 1 low), owner fixes them
- [ ] owner fixes review findings, then commit

**Blockers**: None

**Files Modified**: tests/api/routes/accountRoutes.test.ts, tests/api/server/ctl.test.ts, tests/commands/api/api-ctl.test.ts, docs/ki/conventions.md, docs/work-log.md
**Plan**: .agents/plans/api-route-tests.md
**Git Context**: `dcd7532` rename account routes (head)
**Cycle**: Started 2026-12-03 10:01; Finished -; Plan rounds 0 (skipped — Medium); Change rounds 1; Owner steps -/-

**Verification Status**: Verified - Issues Found
**Pushed**: N/A
**Deployed**: Not needed
**Status**: In progress

## [2026-11-28 21:10] [nxd] [main] scam entries with expiry (roadmap 6d task 1 of 2)

**Objective & Rationale**: roadmap item 6d — auto-publish validated scam scans and expire them. Owner approved a two-task split 2026-11-28: task 1 (this) = `scam_entries` store table → blocklist threat records + expiry sweep + `scam-entries` list/add/remove commands; task 2 = auto-publish on `candidate` verdicts + revalidation rescan + check/scan-queue visibility. Expiry 7 days; manual `scan-domain` candidates also auto-publish (task 2); no public scanner.

**Implementation Plan Summary**:
- Plan `.agents/plans/scam-entries.md` — approved by owner 2026-11-28.
- New `scam_entries` table in `STORE_SCHEMA`; `blocklistEntries` emits active unexpired rows as threat-category below-records; `scam-entries` command (list/add/remove, add guards official+whitelisted); `scan-worker` sweeps expired rows every minute; `restore.ts` STORE_TABLES + command-list + server/links + docs.

**Walkthrough Summary**:
- Implemented in self + 3 worker chunks (tests, KI docs, Finnish owner docs): `scam_entries` schema + helpers in db.ts, `nowMs` param + threat-record merge in blocklist.ts, new `core/scamwatch/entries.ts` (list/add/remove/sweep), new `scam-entries` command, scan-worker sweep call, command-list/links/restore wiring.
- Review round 1 found a duplicated whitelist-match predicate — fixed by moving `sameOrBelow` to `core/pure/validate.ts` and adding shared `whitelistHit` in `core/lists/whitelist.ts` (used by scanPrecheck + scamEntryAdd); plus one Finnish wording fix (`expired` state name). Round 2: no findings.
- Plan deviations recorded in the plan file: command-list golden test + exec bit needed (not in plan's file list); minor helper/return-shape choices within plan latitude.

**Evidence**:
- Verified: `npm run check` green — typecheck + lint + prettier + 777 tests, 0 failures — command output this session (run twice, after review fixes too).
- Verified: change review round 2 clean — `Change review #2: no findings`; report `.agents/reports/verification-findings.md`.
- Verified: plan approved — owner "y" this session.
- Unverified: live block/expiry behavior on mini — owner runs the plan's Manual Verification after push (deploy → file-check accept → check → dig/add/list/remove on example.com).

**Execution Rules**:
- Follow the plan file; owner docs (manual) in Finnish per conventions.md.

**Current Status / TODOs**:
- [x] implement plan steps 1–11
- [x] npm run check green
- [x] change review (code-reviewer)
- [ ] owner manual verification after push (deploy → file-check accept → check → dig/add/list/remove on example.com)

**Blockers**: None

**Files Modified**: core/store/db.ts, core/lists/blocklist.ts, core/lists/whitelist.ts, core/pure/validate.ts, core/store/publish.ts, core/scamwatch/{entries,intake,verdicts}.ts, commands/checks/{scam-entries,scan-worker}.ts, core/system/{command-list,restore}.ts, server/links, tests (db/blocklist/command-list/entries/command), docs/ki (conventions, 01-shared-core, 02-profiles-and-filtering, 04, 05, 06), docs/manual (01, 02), docs/plans/roadmap.md
**Plan**: .agents/plans/scam-entries.md
**Git Context**: 2f2f8ae update readme test count and scan status
**Cycle**: Started 2026-11-28 20:47; Finished -; Plan rounds 2; Change rounds 2; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

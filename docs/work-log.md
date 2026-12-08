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

## [2026-12-08 14:20] [nxd] [main] readability R9h scamwatch

**Objective & Rationale**: finish roadmap item 9 with R9h: make `core/scamwatch` read like the API style with clear full-word names and plainer comments, without behavior, output or file-location changes.

**Implementation Plan Summary**:
- Plan: [readability-r9h-scamwatch.md](file:///Users/markus/nxd/.agents/plans/readability-r9h-scamwatch.md) — owner-approved; independent plan review 3 rounds clean (5+1 findings fixed).
- Rename cryptic helpers across the nine scamwatch modules — queue row codecs (`txt`/`num`/`oneOf`/`rowOf`/`getRow`/`discoveryGet` family → `stringField`/`numberField`/`enumField`/`parseScanQueueRow`/`getScanQueueRow`/`getDiscoveryRow` family, reshaped to `(record, field)`), scanner helpers (`apiJson`/`pollScan`/`storedResult`/`failedResult` → `devinApiJson`/`pollDevinSession`/`buildStoredResult`/`buildFailedResult`), discovery adapters and verdict helpers — then propagate to tests, comments, the KI module rows and the roadmap (R9g done-mark backfill + R9h mark).

**Walkthrough Summary**:
- All nine `core/scamwatch` files renamed per the approved table; `ctx` parameters became `context`, one-letter locals and lambda params became real names; queue field helpers reshaped to `(record, field)` with unchanged `scan queue invalid: <field>` errors.
- TypeScript does not narrow through `never`-returning helper calls, so the object guards use `return invalidX(...)` — the casts the old code needed are gone and behavior is identical.
- Propagated to six test files (imports, call sites, one test name, one stale `markDone` comment), the `01-shared-core.md` scamwatch rows and `docs/plans/roadmap.md`.
- A stray `QUEUED_EXPIRY_MS` import added mid-edit was caught by ESLint and removed; two import-order errors auto-fixed.
- `npm run check` green: typecheck, ESLint, Prettier and 914/914 tests.
- Independent change review round 1 found one low finding (a leftover `ctx` in the queue KI row), fixed; round 2 reported no findings.

**Evidence**:
- Verified: plan approved by owner — owner message "y" this task's earlier session.
- Verified: plan review rounds clean — `.agents/reports/plan-review-readability-r9h-scamwatch.md`.
- Verified: `npm run check` passed typecheck, ESLint, Prettier and 914/914 tests — command output this session.
- Verified: stale-name sweep over code, tests and docs found only allowed history/substr coincidences — command output this session.
- Verified: change review round 1 one low finding fixed, round 2 no findings — `.agents/reports/verification-findings.md` this session.
- Verified: `deploy` applied `aa1611e`; `deploy status` shows `repo: aa1611e · deployed: aa1611e` — owner output this session.
- Verified: `file-check` listed only the nine changed `core/scamwatch` files; `file-check accept` saved `baseline saved: 357 entries` — owner output this session.
- Verified: `check` reported `network OK · machine OK` with no failing rows — owner output this session.

**Execution Rules**:
- Zero behavior change: no output text, file paths, status-file keys, SQL names, CDB keys, cron names, log prefixes or API JSON keys may change; no files moved.

**Current Status / TODOs**:
- [x] write and review the R9h plan
- [x] implement the approved renames and propagation
- [x] run local checks
- [x] independent change review
- [x] commit and push (`aa1611e`)
- [x] owner deploy verification on mini

**Blockers**: None

**Files Modified**: 18 files — the nine `core/scamwatch` targets, six test files, `docs/ki/core/01-shared-core.md`, `docs/plans/roadmap.md`, `docs/work-log.md`
**Plan**: /Users/markus/nxd/.agents/plans/readability-r9h-scamwatch.md
**Git Context**: `aa1611e` clarify scamwatch helper names
**Cycle**: Started 2026-12-08 13:30; Finished 2026-12-08 14:30; Plan rounds 3; Change rounds 2; Owner steps 4/4

**Verification Status**: Verified - No Issues
**Pushed**: Yes (aa1611e)
**Deployed**: Yes (aa1611e)
**Status**: Done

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

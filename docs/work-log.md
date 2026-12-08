## [2026-12-08 11:52] [nxd] [main] readability R9g checks system

**Objective & Rationale**: continue roadmap item 9 with R9g only: make `core/checks` and `core/system` read like the API style with clear full-word names and plainer comments, without behavior, output or file-location changes.

**Implementation Plan Summary**:
- Plan: [readability-r9g-checks-system.md](file:///Users/markus/nxd/.agents/plans/readability-r9g-checks-system.md) — pre-approved by owner 2026-12-08 when the plan is ready; independent plan review round 2 clean.
- Rename the check and system helpers, constants, types, parameters and locals across the twenty-five target files, then update every caller, test, comment and current doc; SQL, CDB, audit, output text, API JSON keys and runtime names stay unchanged. The `getCheck` backup assembly is built explicitly so the serialized `count`/`free`/`ts` keys survive the internal `ts` → `timestampSeconds` rename.

**Walkthrough Summary**:
- Plan drafted from the R9g scope and the `api/` style model; `check-plan.sh` printed `plan ok`.
- Plan review round 1 found five issues: a backup-key passthrough risk, missed doc references, one unrenamed WireGuard helper, an imprecise `check` expected line and an over-broad test-coverage claim; all were fixed.
- Plan review round 2 reported no findings.

**Evidence**:
- Verified: plan review round 2 no findings — `.agents/reports/plan-review-readability-r9g-checks-system-r2.md` read this session.
- Verified: `check-plan.sh` printed `plan ok` after the review fixes — command output this session.
- Verified: owner pre-approved implementation once the plan is ready — owner message this session.

**Execution Rules**:
- No behavior or output change; no file moves; update callers, tests and current docs in the same commit.

**Current Status / TODOs**:
- [x] write and review the R9g plan
- [ ] implement the approved renames and comment cleanup
- [ ] run local checks
- [ ] independent change review
- [ ] commit and push
- [ ] owner deploy verification

**Blockers**: None

**Files Modified**: docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/readability-r9g-checks-system.md
**Git Context**: `bf155d5` finalize work log for list and dnsdist helper rename (head)
**Cycle**: Started 2026-12-08 11:52; Finished -; Plan rounds 2; Change rounds -; Owner steps -/-

**Verification Status**: Not Verified
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-08 06:59] [nxd] [main] readability R9f lists dnsdist

**Objective & Rationale**: continue roadmap item 9 with R9f only: make `core/lists` and `core/dnsdist` read like the API style with clear full-word names and plainer comments, without behavior, output or file-location changes.

**Implementation Plan Summary**:
- Plan: [readability-r9f-lists-dnsdist.md](file:///Users/markus/nxd/.agents/plans/readability-r9f-lists-dnsdist.md) — pre-approved by owner 2026-12-08 when the plan is ready; independent plan review round 2 clean.
- Rename the list and dnsdist helpers, constants, types, parameters and locals across the seventeen target files, then update every caller, test, comment and current doc; SQL, CDB, audit, output text and runtime names stay unchanged.

**Walkthrough Summary**:
- Plan drafted from the R9f scope and the `api/` style model; `check-plan.sh` printed `plan ok`.
- Plan review round 1 found four issues: an incorrect `core/cdb/decide.ts` caller, README history handling, sweep scope and one near-duplicate rename; all were fixed.
- Plan review round 2 reported no findings.
- Renamed the list and dnsdist helpers, constants, types, parameters and locals across the seventeen target files and propagated every caller, test, comment and current doc.
- `npm run check` green; a final stale-name sweep found only allowed history hits.
- Independent change review round 1 found one low finding (caught-error `err` names renamed against the plan's keep-list), fixed; round 2 reported no findings.

**Evidence**:
- Verified: plan review round 2 no findings — `.agents/reports/plan-review-readability-r9f-lists-dnsdist.md` read this session.
- Verified: `check-plan.sh` printed `plan ok` after the review fixes — command output this session.
- Verified: owner pre-approved implementation once the plan is ready — owner message this session.
- Verified: `npm run check` passed typecheck, ESLint, Prettier and 913/913 tests — command output this session.
- Verified: final stale-name sweep over code, tests, KI and owner docs found no renamed-helper references — only dated history lines and the documented `core/cdb/decide.ts` local — command output this session.
- Verified: change review round 2 no findings after the round-1 `err` fix — `.agents/reports/verification-findings.md` read this session.
- Verified: `git push` reported `6de7839` on `main` — command output this session.
- Verified: `deploy` reported commit `6de7839` deployed — owner confirmation this session.
- Verified: `file-check` listed only files changed by this deploy — owner confirmation this session.
- Verified: `file-check accept` reported `baseline saved:` — owner confirmation this session.
- Verified: `check` reported `network OK · machine OK` with no failing rows — owner confirmation this session.

**Execution Rules**:
- No behavior or output change; no file moves; update callers, tests and current docs in the same commit.

**Current Status / TODOs**:
- [x] write and review the R9f plan
- [x] implement the approved renames and comment cleanup
- [x] run local checks
- [x] independent change review
- [x] commit and push
- [x] owner deploy verification

**Blockers**: None

**Files Modified**: 87 files — the seventeen `core/lists`/`core/dnsdist` targets, propagation callers in `commands/` and `core/`, tests, current KI docs, `docs/plans/roadmap.md`, `docs/work-log.md`, `docs/work-log-archive/2026-12.md`
**Plan**: /Users/markus/nxd/.agents/plans/readability-r9f-lists-dnsdist.md
**Git Context**: `6de7839` clarify list and dnsdist helper names
**Cycle**: Started 2026-12-08 06:59; Finished 2026-12-08 10:41; Plan rounds 2; Change rounds 2; Owner steps 4/4

**Verification Status**: Verified - No Issues
**Pushed**: Yes (6de7839)
**Deployed**: Yes (6de7839)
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

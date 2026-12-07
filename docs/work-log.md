## [2026-12-07 16:06] [nxd] [main] readability R9a format helpers

**Objective & Rationale**: make the shared formatting helpers read like the owner's API code — clear full-word names and plain-English comments — without changing command behavior or output.

**Implementation Plan Summary**:
- Plan: [readability-r9a-format-helpers.md](file:///Users/markus/nxd/.agents/plans/readability-r9a-format-helpers.md) — approved by owner 2026-12-07.
- Rename 18 unclear helpers in `core/pure/format.ts`, update every caller/test in the same commit, and update current comments that name them.
- Add the project naming rule to `docs/ki/conventions.md` and record the wider R9 readability series in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Plan review ran 3 rounds; round 1 found a wrong `check` expectation and missed comment references, round 2 found one missed test-name reference, round 3 was clean.
- Renamed 359 identifiers in 51 TypeScript files with an identifier-aware script, then rewrote `core/pure/format.ts` comments and unclear local names in plain English.
- Updated current comment/test/doc references, the project readability rule, the shared-core KI and the R9 roadmap entry.
- The old scratch probe `.agents/report-probe.cjs` blocked repo-wide ESLint; owner chose to delete it, then the full check passed.
- Change review round 1 was clean; round 2 checked the roadmap done-mark delta and was clean.
- Committed and pushed `848003c`; the owner deployed it and all server checks passed.

**Evidence**:
- Verified: owner approved the plan — owner answer this session.
- Verified: `npm run check` passed typecheck, ESLint, Prettier and 913/913 tests — command output this session.
- Verified: `node --check` passed every changed TypeScript file — command output this session.
- Verified: TypeScript string literals were unchanged except intended test names — AST comparison command this session.
- Verified: change review round 2 had no findings — `.agents/reports/verification-findings.md` read this session.
- Verified: `deploy` reported commit `848003c` deployed — owner-pasted output this session.
- Verified: `file-check` reported `Files · OK` — owner-pasted output this session.
- Verified: `file-check accept` reported `baseline saved:` — owner-pasted output this session.
- Verified: `check` reported `WORKS` — owner-pasted output this session.

**Execution Rules**:
- No behavior or output change; no file moves; deploy verification by the owner after commit and push.

**Current Status / TODOs**:
- [x] plan written, reviewed and approved
- [x] implement the approved readability changes
- [x] run local checks and fix failures
- [x] independent change review
- [x] commit and push
- [x] owner deploy verification: `deploy`, `file-check`, `file-check accept`, `check`

**Blockers**: None

**Files Modified**: `core/pure/format.ts` + 53 caller/test TypeScript files; `docs/ki/conventions.md`, `docs/ki/core/01-shared-core.md`, `docs/plans/roadmap.md`, `docs/work-log.md`
**Plan**: /Users/markus/nxd/.agents/plans/readability-r9a-format-helpers.md
**Git Context**: `848003c clarify core formatting helper names`
**Cycle**: Started 2026-12-07 14:59; Finished 2026-12-07 16:06; Plan rounds 3; Change rounds 2; Owner steps 4/4
**Verification Status**: Verified - No Issues
**Pushed**: Yes (848003c)
**Deployed**: Yes (848003c)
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

## [2026-12-07 21:23] [nxd] [main] readability R9d cdb store

**Objective & Rationale**: continue roadmap item 9 with R9d only: make `core/cdb` and `core/store` read like the API style with clear full-word helper names and plainer comments, without behavior, output or file-location changes.

**Implementation Plan Summary**:
- Plan: [readability-r9d-cdb-store.md](file:///Users/markus/nxd/.agents/plans/readability-r9d-cdb-store.md) — pre-approved by owner 2026-12-07; plan review round 1 found a missing dnsdist-restart disclosure and a loose API citation, round 2 was clean.
- Rename cdb/store helper exports in one atomic pass, update every caller, test, comment and current document.
- Keep SQL text, cdb key strings, binary layouts, audit lines, error messages and command output unchanged.

**Walkthrough Summary**:
- Renamed the cdb/store helper exports (image build/write/parse, wire-name and record codecs, decide/publish/bundle readers, store transaction and entity helpers) across the ten target files and updated every caller, test and current KI doc.
- Clarified local names and comments inside the target files; `server/dnsdist/dnsdist.conf` got comment-only updates (3 Lua comment lines), so it needs a dnsdist restart at deploy.
- Current docs updated to the new names; dated history (roadmap done entries, work-log archive, `docs/ki/core/README.md`, decision docs) left unchanged.
- `npm run check` green; independent change review round 1 clean.

**Evidence**:
- Verified: plan review round 2 clean — `.agents/reports/plan-review-readability-r9d-cdb-store-round2.md` (earlier session).
- Verified: `npm run check` passed typecheck, ESLint, Prettier and 913/913 tests — command output this session.
- Verified: change review round 1 had no findings — `.agents/reports/verification-findings.md` read this session.
- Verified: literal-fingerprint comparison showed only `server/dnsdist/dnsdist.conf` changed at whole-file level (comments only) — earlier session.
- Unverified: live behavior on mini — owner runs the deploy verification after push.

**Execution Rules**:
- No behavior or output change; no file moves; update callers, tests and current docs in the same commit.

**Current Status / TODOs**:
- [x] write the R9d plan
- [x] run plan checks and independent plan review
- [x] implement the approved renames and comment cleanup
- [x] run local checks
- [x] independent change review
- [x] commit and push
- [ ] owner deploy verification

**Blockers**: None

**Files Modified**: 63 files — the ten `core/cdb`/`core/store` targets, callers in `commands/` and `core/`, `server/dnsdist/dnsdist.conf` (comments only), tests, `docs/ki/{conventions,core/01-shared-core,server/02-profiles-and-filtering,server/05-monitoring-and-cli}.md`, `docs/plans/roadmap.md`, `docs/work-log.md`
**Plan**: /Users/markus/nxd/.agents/plans/readability-r9d-cdb-store.md
**Git Context**: `59e2e25` finalize work log for pure helper rename
**Cycle**: Started 2026-12-07 19:43; Finished -; Plan rounds 2; Change rounds 1; Owner steps 0/4
**Verification Status**: Verified - No Issues
**Pushed**: With this commit
**Deployed**: No
**Status**: In progress

## [2026-12-07 18:56] [nxd] [main] readability R9c pure

**Objective & Rationale**: finish roadmap item 9 R9c by making the remaining shared pure helpers read like the API style — clear full-word names and plain-English comments — without changing behavior, output or file locations.

**Implementation Plan Summary**:
- Plan: [readability-r9c-pure.md](file:///Users/markus/nxd/.agents/plans/readability-r9c-pure.md) — pre-approved by owner 2026-12-07; independent plan review round 1 found one weak server-check expectation, round 2 was clean.
- Rename validation, DoH and WireGuard helper exports in one atomic pass, then update every caller, test and current document.
- Keep output data fields such as `dohUrl`, validation behavior, URL strings and the mobileconfig file name unchanged.

**Walkthrough Summary**:
- Renamed 277 identifiers in 41 TypeScript files with a TypeScript-aware script, then clarified target-file local names and comments.
- Updated test names, source comments and current KI/owner-doc references; dated history stayed unchanged.
- The unrelated local `DOMAIN_RE` in `core/scamwatch/discovery.ts` and the output data field `dohUrl` stayed unchanged.
- Change review round 1 found one broken test comment; it was fixed, and round 2 was clean.

**Evidence**:
- Verified: plan review round 2 had no findings — `.agents/reports/plan-review-readability-r9c-pure-round2.md` read this session.
- Verified: focused pure tests passed 14/14 — command output this session.
- Verified: `npm run check` passed typecheck, ESLint, Prettier and 913/913 tests — command output this session.
- Verified: `node --check` passed every changed TypeScript file — command output this session.
- Verified: production TypeScript string, regex and template literals were unchanged in 39/39 changed files — AST comparison command this session.
- Verified: change review round 2 had no findings — `.agents/reports/verification-findings.md` read this session.
- Verified: `deploy` reported commit `0831f84` deployed — owner confirmation this session.
- Verified: `file-check` listed only files changed by this deploy — owner confirmation this session.
- Verified: `file-check accept` reported `baseline saved:` — owner confirmation this session.
- Verified: `check` reported `network OK · machine OK` with no failing rows — owner confirmation this session.

**Execution Rules**:
- No behavior or output change; no file moves; update callers, tests and current docs in the same commit.

**Current Status / TODOs**:
- [x] write the R9c plan
- [x] run plan checks and independent plan review
- [x] implement the approved renames and comment cleanup
- [x] run local checks
- [x] independent change review
- [x] commit and push
- [x] owner deploy verification: `deploy`, `file-check`, `file-check accept`, `check`

**Blockers**: None

**Files Modified**: 39 production TypeScript files across `api/`, `commands/` and `core/`; 6 test files; `docs/ki/conventions.md`, `docs/ki/core/01-shared-core.md`, `docs/ki/server/{02-profiles-and-filtering,03-security-and-networking}.md`, `docs/manual/06-technologies.md`, `docs/plans/roadmap.md`, `docs/work-log.md`, `docs/work-log-archive/2026-12.md`
**Plan**: /Users/markus/nxd/.agents/plans/readability-r9c-pure.md
**Git Context**: `0831f84 clarify core pure helper names`
**Cycle**: Started 2026-12-07 18:15; Finished 2026-12-07 18:56; Plan rounds 2; Change rounds 2; Owner steps 4/4
**Verification Status**: Verified - No Issues
**Pushed**: Yes (0831f84)
**Deployed**: Yes (0831f84)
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

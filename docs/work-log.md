## [2026-11-29 22:11] [nxd] [main] api error handlers and system check route

**Objective & Rationale**: prepare the api service for later api-v1 phases — one place for error replies, one list where routes register, and the first privileged system-check action through `api-ctl`.

**Implementation Plan Summary**:
- Shared `errorHandler`/`notFoundHandler` in `api/handlers.ts` (NxdError kind → status, sanitized 500 log); routes register from `api/routes/system.ts`.
- `GET /health` moved beside `GET /check`; `/check` calls root-only `commands/api/api-ctl.ts` through `api/ctl.ts` and JSON output.
- `Config` type annotation removed; `NxdErrorKind` changed to a type union with `unauthorized`/`forbidden`; `api-ctl` added to `server/links`.

**Walkthrough Summary**:
- Staged, uncommitted on top of f43b827. Earlier review rounds are superseded by the current staged diff.
- Independent staged-change review this session found 3 high and 4 low findings: raw root stderr exposure, missing sudoers rule, bad `server/links` path, plus smaller contract/input/test issues.
- Fixes implemented per `.agents/plans/fix-api-v1-review.md`: `api/ctl.ts` uses the allowed sudo argv and hides child stderr, `/health` returns `{ ok: true }`, `api-ctl` validates args/actions, `server/system/sudoers-20-nxd-api` + manifest row added, `api-ctl` registered in `server/links` and `command-list.ts`, and KI/owner docs updated.

**Evidence**:
- Verified: change review this session — 3 high and 4 low findings; report `.agents/reports/verification-findings.md`.
- Verified: review-session checks passed — `npm run typecheck`, ESLint on changed TypeScript files, Prettier check on changed TypeScript files, and `npm test` (801 tests).
- Verified: `npm run check` green after the fixes — typecheck + lint + prettier + 806 tests, 0 failures — command output this session.
- Verified: change reviews clean — `Change review #2: no findings` (full staged diff) and `Change review #3: no findings` (the three new test files); report `.agents/reports/verification-findings.md`.
- Verified: `deploy status` on mini — `repo: eeb0ef7 · deployed: eeb0ef7`, in sync — owner output this session.

**Execution Rules**:
- Owner docs in Finnish per `conventions.md`; the API binds loopback only until the plan's legal gates are done.

**Current Status / TODOs**:
- [x] error handlers + route registry + healthcheck route (staged)
- [x] staged-change review (issues found)
- [x] fix review findings (3 high, 4 low) — implemented, `npm run check` green
- [x] change review on the fixes — clean
- [x] commit + push — `eeb0ef7`, owner server checks passed (`sudo -l -U nxd-api`, `/health`, `/check`)
- [x] deploy confirm — `deploy status`: repo = deployed (`eeb0ef7`); later api-v1 phases stay tracked in `docs/plans/api-v1.md`

**Blockers**: None

**Files Modified**: api/{config.ts,ctl.ts,handlers.ts,server.ts,routes/system.ts}, api/enums/path.enum.ts, api/routes/{index.ts,system/healthcheck.ts}, commands/api/api-ctl.ts, core/runtime/errors.ts, core/system/command-list.ts, server/{links,manifest,system/sudoers-20-nxd-api}, tests/{api,commands/api,core/system/command-list.test.ts}, docs/ki/{conventions.md,core/01-shared-core.md,server/03-security-and-networking.md,server/05-monitoring-and-cli.md,server/06-conventions.md}, docs/manual/{01-manual.md,02-reference.md} (committed eeb0ef7)
**Plan**: .agents/plans/fix-api-v1-review.md
**Git Context**: eeb0ef7 add api system check route via api-ctl (HEAD, pushed)
**Cycle**: Started -; Finished 2026-11-29 22:52; Plan rounds 3; Change rounds 7; Owner steps 3/3

**Verification Status**: Verified - No Issues
**Pushed**: Yes (eeb0ef7)
**Deployed**: Yes (eeb0ef7 — `deploy status`: repo = deployed, in sync)
**Status**: Done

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

## [2026-11-29 15:34] [nxd] [main] api error handlers and route registry

**Objective & Rationale**: prepare the api service for later api-v1 phases — one place for error replies and one list where routes register.

**Implementation Plan Summary**:
- Shared `errorHandler`/`notFoundHandler` in `api/handlers.ts` (NxdError kind → status, sanitized 500 log); routes register from `api/routes/index.ts`; `GET /health` moved to `api/routes/system/healthcheck.ts` via `api/enums/path.enum.ts`; `Config` renamed `APIConfig`; start script fixed to `node --watch server.ts`.

**Walkthrough Summary**:
- Staged, uncommitted on top of f1e2dc3. Four change-review rounds: round 1 found a raw-error leak to the log (fixed), rounds 2–4 clean; round 2 verified live on port 8099.

**Evidence**:
- Verified: change review round 4 — no findings; report `.agents/reports/verification-findings.md` (round 4 also re-verified live on port 8099 after the `NxdErrorKind` const-object change; `npm run check` green, 801 tests).
- Verified: staged diff re-read this session — the only delta since round 2 is one client-facing reply string (`'unexpected nxd error'`); no test or doc references it.

**Execution Rules**:
- Owner docs in Finnish per `conventions.md`; the API binds loopback only until the plan's legal gates are done.

**Current Status / TODOs**:
- [x] error handlers + route registry + healthcheck route (staged)
- [ ] commit + push (awaiting owner approval)
- [ ] later api-v1 phases per `docs/plans/api-v1.md`

**Blockers**: None

**Files Modified**: api/{config.ts,handlers.ts,package.json,server.ts}, api/enums/path.enum.ts, api/routes/{index.ts,system/healthcheck.ts}, core/runtime/errors.ts (staged, uncommitted)
**Plan**: None
**Git Context**: f1e2dc3 finalize api skeleton service (HEAD, pushed); staged on top
**Cycle**: Started -; Finished -; Plan rounds -; Change rounds 4; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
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

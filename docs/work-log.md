## [2026-11-29 13:23] [nxd] [main] api-v1 phase 0: Fastify skeleton service + check integration

**Objective & Rationale**: first step of `docs/plans/api-v1.md` — a minimal Fastify API on `127.0.0.1:8080` running as `nxd-api` under systemd, deployed with the repo, so later phases (`api-ctl.ts`, routes, sudoers, Caddy) have a running service to build on.

**Implementation Plan Summary**:
- Plan: `docs/plans/api-v1.md` — phase 0 scope only; `api-ctl.ts`, routes, sudoers and the Caddy route remain for later phases.
- npm workspace: `api/` package (`nxd-api`, `type: module`, fastify); root `package.json` gains `workspaces`; one root lockfile.
- `api/server.ts` + `config.ts`: `GET /health` → `{"ok":true}` on loopback only; systemd skeleton `api.service` + `api.conf` drop-in (`User=nxd-api`, `Restart=always`); manifest rows for `api/`, the lockfile and both unit files.
- New deploy post-action `npm-ci` (`npm ci --omit=dev` in `/opt/nxd` when package files change); api code changes trigger `restart:api`; `bin.npm=/usr/bin/npm` verified on mini.

**Walkthrough Summary**:
- Owner created the `api/` skeleton and the `nxd-api` user; main agent wired the manifest rows, `api.service`, the `npm-ci` action and the docs (KI-04 vocabulary, api-v1.md one-time steps).
- Skeleton change review: round 1 found 9 issues (lost regex anchors, missing `npm-ci` dispatch branch, wrong `cwd`, missing `bin.npm`, missing test) — all fixed; round 2 clean.
- Deploy on mini installed 55 prod packages; owner enabled `api.service`; `check` flagged `NEW tcp/8080` → follow-up commit adds `api` to `CHECK_SERVICES`, `tcp/8080` to the `EXPECTED` allowlist and matching tests/docs.
- Check follow-up review: 5 rounds — stale test assertion and stale doc service lists fixed along the way; round 5 clean. Owner briefly added an `API` row to `check-all.ts` and reverted it — not in the commit.

**Evidence**:
- Verified: `npm run check` green — 801 tests, 0 failures — command output this session.
- Verified: change reviews clean — round 2 (skeleton) and round 5 (check follow-up) `no findings`; report `.agents/reports/verification-findings.md`; review-gate marked.
- Verified: deployed and running on mini — owner pasted `deployed 3b6a19d`, `systemctl status api.service` active running `/usr/bin/node /opt/nxd/api/server.ts`, `check` all OK (`Services OK (4/4)`, `Listening OK`).
- Verified: health endpoint — owner pasted `curl 127.0.0.1:8080/health` → `{"ok":true}`.

**Execution Rules**:
- Owner docs in Finnish per `conventions.md`; the API binds loopback only until the plan's legal gates are done.

**Current Status / TODOs**:
- [x] api workspace + `/health` skeleton
- [x] systemd unit + manifest rows + `npm-ci` deploy action
- [x] deploy + enable + verify on mini
- [x] `check` integration (watched service + port + docs)

**Blockers**: None

**Files Modified**: api/{config.ts,server.ts,package.json}, package.json, package-lock.json, tsconfig.json, core/runtime/bin.ts, core/checks/{check.ts,probes.ts}, server/{deploy.ts,manifest}, server/systemd/{api.service,api.service.d/api.conf}, tests/{server/deploy.test.ts,core/checks/check.test.ts,core/checks/probes.test.ts}, docs/ki/server/{04-operations-and-deploy.md,05-monitoring-and-cli.md}, docs/manual/{03-troubleshooting.md,06-technologies.md}, docs/plans/api-v1.md
**Plan**: docs/plans/api-v1.md (phase 0)
**Git Context**: 28d4fae add api skeleton service with npm-ci deploy action; 3b6a19d watch api service in check
**Cycle**: Started 2026-11-29 11:45; Finished 2026-11-29 13:23; Plan rounds -; Change rounds 2 + 5; Owner steps 4/4

**Verification Status**: Verified - No Issues
**Pushed**: Yes (3b6a19d)
**Deployed**: Yes (3b6a19d)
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

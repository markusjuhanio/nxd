## [2026-12-14 20:53] [nxd] [main] threat-stats-count — anonymous threat-block counts

**Objective & Rationale**: Count blocked `threat`-category queries anonymously in `/var/lib/nxd-stats/YYYY-MM-DD.stats` (`_all` + `stats-on` profiles) without logging domain names or user identities when `set-threats` is off.

**Implementation Plan Summary**:
- Plan: [threat-stats-count.md](file:///Users/markus/.gemini/antigravity/brain/e403f89a-4e92-4abf-9189-f7f9683be138/threat-stats-count.md) — Complexity 5/10, Plan review: 3 rounds (no findings), owner approved.
- Add 4th field (`threats`) to `.stats` lines while keeping 3-field historical lines readable (`threats = 0`).
- Expose `threats` in `core/dnsdist/stats.ts`, `core/dnsdist/usage.ts`, and `commands/users/usage.ts`.

**Walkthrough Summary**:
- `server/dnsdist/dnsdist.conf`: added `TAG.threatHit` (`nxdth`), updated `loadDayStats` (3/4-field), `writeDayStats`, `recordQueryStat`, request-side block path, and `uncloakResponse` so threat blocks increment `t` even when `thrOff` is true while `threatLog` remains gated on `not rec.thrOff`.
- `core/dnsdist/stats.ts`, `core/dnsdist/usage.ts`, `commands/users/usage.ts`: added `threats` to `StatsTotals`, `UsageRow`, `UsageAccount`, `getUsage`, and the `usage` CLI `threat` column.
- Updated `tests/core/dnsdist/{stats,usage}.test.ts`, `tests/commands/users/usage.test.ts`, `tests/commands/api/api-ctl.test.ts`, `docs/ki/{conventions.md,core/01-shared-core.md,server/05-monitoring-and-cli.md}`, and `docs/manual/{01-manual,02-reference,03-troubleshooting}.md`.

**Evidence**:
- Verified: `fnm exec --using=.node-version -- npm run check` (`tsc --noEmit`, `eslint .`, `prettier --check .`, `node --test tests/` — 814/814 passing).
- Verified: independent change review (`full-review`) — round 1 had 4 low findings (all fixed), round 2 returned `no findings` (`.agents/reports/verification-findings.md`).
- Unverified: live `dnsdist` execution on `mini` (`deploy`, `file-check accept && check`, `usage` pending after push).

**Execution Rules**: None

**Current Status / TODOs**:
- [x] plan approval, implementation, local checks, independent change review
- [ ] commit, push, and run 3 owner verification steps on `mini`

**Blockers**: None

**Files Modified**: commands/users/usage.ts, core/dnsdist/stats.ts, core/dnsdist/usage.ts, server/dnsdist/dnsdist.conf, tests/core/dnsdist/stats.test.ts, tests/core/dnsdist/usage.test.ts, tests/commands/users/usage.test.ts, tests/commands/api/api-ctl.test.ts, docs/ki/conventions.md, docs/ki/core/01-shared-core.md, docs/ki/server/05-monitoring-and-cli.md, docs/manual/01-manual.md, docs/manual/02-reference.md, docs/manual/03-troubleshooting.md, docs/work-log.md
**Plan**: /Users/markus/.gemini/antigravity/brain/e403f89a-4e92-4abf-9189-f7f9683be138/threat-stats-count.md
**Git Context**: base `a8f4afc`
**Cycle**: Started 2026-12-14 20:44; Finished -; Plan rounds 3; Change rounds 2; Owner steps 0/3

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-12 14:40] [nxd] [main] boring-code cleanup 13-6 — server/dnsdist/dnsdist.conf
- Base commit: `bf05dc4` → `269decf`
- Plan artifact: `boring-code-task-6-dnsdist.md` (Plan rounds: 2)
- Status: Done (review rounds: 1, no findings; deployed `269decf` on `mini`, 6/6 owner steps passed)
- Checks: `tsc --noEmit` (0 errors), `eslint .` (0 errors), `npm test` (813/813 passing)

## [2026-12-12 10:09] [nxd] [main] boring-code cleanup 13-3 — server/ deploy engine

**Objective & Rationale**: owner request — implement roadmap item 13-3 (`server/` deploy engine boring-code cleanup) across `server/deploy.ts`, `server/deploy-scan.ts`, and `server/deploy-apply.ts`.

**Implementation Plan Summary**:
- Plan: [boring-code-task-3-deploy.md](file:///Users/markus/.gemini/antigravity/brain/eb2a3a36-5e65-4cf3-bc99-2e6bddc0405e/boring-code-task-3-deploy.md) — Complexity 6/10, Plan review: 2 rounds (no findings), owner approved.
- Remove `process.chdir(ctx.repoDir)`, centralize `NXD_DEPLOY_REEXEC`, pass explicit `cwd: ctx.repoDir` to all `git` commands, and flatten deep nesting and duplicate walks.

**Walkthrough Summary**:
- `server/deploy.ts`: replaced `process.chdir(ctx.repoDir)` with `verifyRepoDir(ctx.repoDir, io)` (`statSync`), centralized `isReexec = Boolean(process.env[REEXEC_ENV_KEY])`, and passed `actions` and `scan.changedRows` directly.
- `server/deploy-scan.ts`: exported `REEXEC_ENV_KEY`, replaced recursive `walkSuffix` with iterative non-symlink-following `walkEntries`, passed `cwd: ctx.repoDir` to all 7 `git` calls, tightened `scanFileRow` `catch` to `ENOENT`/`EISDIR`, and flattened `scanDirRow`, `staleLinkList`, `badLines`, and `scanChanges`.
- `server/deploy-apply.ts`: removed `MergedActions` and `walkPrevFiles`, flattened `preflight` and `copyChanges` (`missingAncestorDirs`, `copyDirRow`, `copyFileRow`), extracted `systemdActionsFor`, `buildPostActionCommand`, and `runSinglePostAction`.
- Updated `tests/server/deploy.test.ts` (assert `process.cwd()` unchanged, `repo directory unavailable`, non-directory repo, explicit `cwd`, and `none` in `pending`), `docs/ki/server/04-operations-and-deploy.md`, and `docs/plans/roadmap.md`.

**Evidence**:
- Verified: `tsc --noEmit`, `eslint .`, `prettier --check server/ tests/server/deploy.test.ts`, and `npm test` (810/810 passing, including `tests/server/deploy.test.ts` 74/74).
- Verified: independent change review (`full-review` profile) — round 1 had 2 findings (1 medium, 1 style), round 2 had 1 medium finding, round 3 returned `no findings` (`.agents/reports/verification-findings.md`).

**Execution Rules**: server deploy on `mini` may wait until `13-1..13-5` finish.

**Current Status / TODOs**:
- [x] plan approval, implement 13-3, local checks, independent change review, commit + push
- [ ] owner deploy + health check on `mini` when convenient

**Blockers**: None

**Files Modified**: server/deploy.ts, server/deploy-scan.ts, server/deploy-apply.ts, tests/server/deploy.test.ts, docs/ki/server/04-operations-and-deploy.md, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/.gemini/antigravity/brain/eb2a3a36-5e65-4cf3-bc99-2e6bddc0405e/boring-code-task-3-deploy.md
**Git Context**: base `772d14e`
**Cycle**: Started 2026-12-12 10:00; Finished -; Plan rounds 2; Change rounds 3; Owner steps 0/0

**Verification Status**: Verified - No Issues
**Pushed**: With this commit
**Deployed**: No
**Status**: In progress

## [2026-12-12 09:41] [nxd] [main] boring-code cleanup 13-2 — commands/

**Objective & Rationale**: owner request — implement roadmap item 13-2 (`commands/` boring-code cleanup) across 14 CLI command files with zero behavior change.

**Implementation Plan Summary**:
- Plan: [boring-code-task-2-commands.md](file:///Users/markus/.gemini/antigravity/brain/eb2a3a36-5e65-4cf3-bc99-2e6bddc0405e/boring-code-task-2-commands.md) — Complexity 5/10, Plan review: 1 round (no findings), owner approved.
- Flatten deep nesting and `if/else if` chains, remove thin single-use wrappers, and make side effects explicit across `commands/{users,checks,system}/` (including standalone `collect-evidence.mts`).

**Walkthrough Summary**:
- `commands/users/` (`rate-limit.ts`, `show-users.ts`, `show-domains.ts`, `update-all-profiles.ts`, `usage.ts`): added upfront guards, flat early returns, non-mutating `sortRows`, and direct row carrying without re-scanning.
- `commands/checks/` (`check-details.ts`, `debug-log.ts`, `inspect.ts`, `why.ts`): flattened nesting, replaced closure-dispatch `DEBUG_COLORS` with `DEBUG_RESULT_COLORS` + `blocked (` check, removed `catsText`, extracted `describeWhyOutcome`.
- `commands/system/` (`cdb-fixture.ts`, `lists-update.ts`, `restore-test.ts`, `wg-psk.ts`, `collect-evidence.mts`): moved `realpathSync('/tmp')` and root/umask checks out of module scope, flattened loops and arg parsing, removed `log` and `itemLine` wrappers, and aligned `pipeTar` error handling.
- Added edge-case tests in `rate-limit.test.ts`, `update-all-profiles.test.ts`, `check-details.test.ts`, and `restore-test.test.ts`; updated `docs/ki/conventions.md` (`:162, :173`) and marked `13-2` done in `docs/plans/roadmap.md`.

**Evidence**:
- Verified: `tsc --noEmit`, `eslint .`, `prettier --check commands/ tests/`, `npm test` (807/807 passing), `node --check commands/system/collect-evidence.mts`, and non-root smoke check on `collect-evidence.mts` (exit 1).
- Verified: independent change review (`full-review` profile) — round 1 had 1 high finding (`restore-test.ts` omitted), fixed and round 2 returned `no findings` (`.agents/reports/verification-findings.md`).

**Execution Rules**: zero behavior change for 13-1..13-5; server deploy on `mini` may wait until `13-1..13-5` finish.

**Current Status / TODOs**:
- [x] plan approval, implement 13-2, add tests, update docs, local checks, independent change review
- [x] commit + push (`772d14e`)
- [ ] owner deploy + health check on `mini` when convenient

**Blockers**: None

**Files Modified**: commands/checks/{check-details,debug-log,inspect,why}.ts, commands/system/{cdb-fixture,collect-evidence.mts,lists-update,restore-test,wg-psk}.ts, commands/users/{rate-limit,show-domains,show-users,update-all-profiles,usage}.ts, tests/commands/{checks/check-details,system/restore-test,users/rate-limit,users/update-all-profiles}.test.ts, docs/ki/conventions.md, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/.gemini/antigravity/brain/eb2a3a36-5e65-4cf3-bc99-2e6bddc0405e/boring-code-task-2-commands.md
**Git Context**: base `6337d8c`
**Cycle**: Started 2026-12-12 09:30; Finished -; Plan rounds 1; Change rounds 2; Owner steps 0/0

**Verification Status**: Verified - No Issues
**Pushed**: Yes (772d14e)
**Deployed**: No
**Status**: In progress

## [2026-12-12 08:57] [nxd] [main] boring-code cleanup 13-1 — api and api-ctl

**Objective & Rationale**: owner request — record the 6-task codebase boring-code cleanup split in `docs/plans/roadmap.md` and complete Task 1 (`api/` and `commands/api/`).

**Implementation Plan Summary**:
- Plan: [boring-code-task-1-api.md](file:///Users/markus/.gemini/antigravity/brain/1d4df8ab-bbe1-40fb-b5ec-20f54f0e3e6a/boring-code-task-1-api.md) — Complexity 4/10, Plan review: 2 rounds (no findings), owner pre-approved.
- Record the 6-task boring-code cleanup split in `docs/plans/roadmap.md` (`## 13. Codebase boring-code cleanup`) and flatten control flow/error handling in `api/server/ctl.ts`, `api/server/handlers.ts`, and `commands/api/api-ctl.ts`.

**Walkthrough Summary**:
- `api/server/ctl.ts`: hoisted `NODE_PATH` and `API_CTL_PATH` constants and added an early `r.code === 0` return while preserving `stderr: 'capture'` suppression and the generic fallback error.
- `api/server/handlers.ts`: replaced the 8-case `switch` with `NXD_ERROR_STATUS` lookup and upfront `!isNxdError` / `!Object.hasOwn(...)` guards; added `tests/api/server/handlers.test.ts` via Fastify `app.inject`.
- `commands/api/api-ctl.ts`: added `writeErrorJson`, replaced `args[0] as ActionKey` with `args.at(0)` + upfront guards, and narrowed `try/catch` to `entry.action(...)`.

**Evidence**:
- Verified: `node --check` clean on `api/server/{ctl,handlers}.ts` and `commands/api/api-ctl.ts`; `npx tsc --noEmit`, `npx eslint .`, `npx prettier --check` on changed TS files, and `npm test` (805/805 passing).
- Verified: independent change review (`full-review` profile) — round 1 had 1 low finding (roadmap file counts), fixed in `docs/plans/roadmap.md` (`.agents/reports/verification-findings.md`).

**Execution Rules**: zero behavior change for 13-1..13-5; 13-6 (`dnsdist.conf`) needs live DNS verification on `mini`.

**Current Status / TODOs**:
- [x] plan approval, implement 13-1, local checks, independent change review, commit + push
- [ ] owner deploy + health check on `mini` when convenient

**Blockers**: None

**Files Modified**: api/server/{ctl,handlers}.ts, commands/api/api-ctl.ts, tests/api/server/handlers.test.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/.gemini/antigravity/brain/1d4df8ab-bbe1-40fb-b5ec-20f54f0e3e6a/boring-code-task-1-api.md
**Git Context**: base `1f005d0`
**Cycle**: Started 2026-12-12 08:57; Finished -; Plan rounds 2; Change rounds 1; Owner steps 0/5

**Verification Status**: Verified - No Issues
**Pushed**: With this commit
**Deployed**: No
**Status**: In progress

## [2026-12-11 21:23] [nxd] [main] cloud domain scanner — plan ready

**Objective & Rationale**: owner request — design an isolated cloud-runnable domain scanner (GitHub Actions + Playwright + Gemini 4 Hydrogen Medium) to inspect suspicious domains, take a screenshot, and output a verdict report before manual blocklist addition.

**Implementation Plan Summary**:
- Plan: [cloud-domain-scanner.md](file:///Users/markus/.gemini/antigravity/brain/412347d5-c865-4928-8225-40e48ee99148/cloud-domain-scanner.md) — Complexity 4/10, plan ready, awaiting owner approval; `check-plan.sh` prints `plan ok`.
- Standalone `scanner/` package (outside root workspaces and `mini` deploy) with precheck, SSRF guard, Playwright Chromium capture, and Gemini 4 Hydrogen (`gemini-4-hydrogen`, Medium thinking) structured verdict.
- Manual `workflow_dispatch` GitHub Actions workflow writing `report.md` to job summary and uploading `screenshot.png`, `report.md`, and `report.json` as 30-day artifacts.

**Walkthrough Summary**:
- Designed the architecture with the owner (GitHub Actions, no `mini` CLI command yet, Gemini 4 Hydrogen Medium effort) and wrote the plan.
- Completed 2 independent `full-review` plan-review rounds (6 findings fixed in round 1; round 2 returned `no findings`).
- Also updated `~/agent-setup/planned-mode.md` (`RequestFeedback: false` while drafting/reviewing, `true` only after `check-plan.sh` and plan review pass).

**Evidence**:
- Verified: `check-plan.sh` prints `plan ok` after final edit; independent plan review (`full-review`) round 2 returned `Plan review #2: no findings` (`.agents/reports/plan-review-cloud-domain-scanner.md`).
- Unverified: live GitHub Actions execution and exact Gemini 4 Hydrogen token cost ($0.02–$0.05 estimated) — pending implementation and manual verification.

**Execution Rules**: keep `scanner/` out of root `package.json` `workspaces` and `mini` deploy; never auto-commit domains to `nxd-threat.txt`; pass `${{ inputs.domain }}` via `env:` in workflow.

**Current Status / TODOs**:
- [x] design architecture, write plan, pass `check-plan.sh` and 2 rounds of independent plan review
- [ ] owner plan approval
- [ ] implement `scanner/` package, `.github/workflows/scan-domain.yml`, unit tests, and docs updates
- [ ] run local checks + independent change review, commit/push, and run owner manual verification on GitHub Actions

**Blockers**: None

**Files Modified**: None in repo yet (plan artifact + `.agents/reports/` + `~/agent-setup/planned-mode.md`)
**Plan**: /Users/markus/.gemini/antigravity/brain/412347d5-c865-4928-8225-40e48ee99148/cloud-domain-scanner.md
**Git Context**: base `d6d1029` (clean)
**Cycle**: Started 2026-12-11 21:03; Finished -; Plan rounds 2; Change rounds -; Owner steps -/-

**Verification Status**: N/A
**Pushed**: Yes (d6d1029)
**Deployed**: Not needed
**Status**: In progress

## [2026-12-10 14:23] [nxd] [main] core boring batch 23 — network events and WireGuard

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 23 (final batch) covers `core/system/events.ts`, `core/system/wireguard.ts` and `core/pure/wireguard.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-23-events-wireguard.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-23-events-wireguard.md) — owner pre-approved implementation; Complexity 5, plan review ran with 4 findings (1 high, 3 low), all fixed in the plan (`startVpnPoll` must be async/`Promise<NodeJS.Timeout>` because it awaits the `wg show` seed before `setInterval`); `check-plan.sh` prints `plan ok`.
- Split the ~400-line `streamLiveEvents` into seven verbatim module helpers and flatten the orchestrator; dedup the rotate/rollback peer preamble in `wireguard.ts`; lowercase plain-English comments.
- Strict TypeScript typing stays; every emitted string, stream/poll order, error path and timer behavior stays identical.

**Walkthrough Summary**:
- `core/system/events.ts` `streamLiveEvents` is now flat orchestration (~100 lines): tagger → clear/header → five `stream()` pushes (access.log WEB, kernel journalctl fan-out, sshd/sudo auth, files.log FILE) → `startLimitPoll`/`startDohPoll`/`await startVpnPoll` → `Promise.all` → three `clearInterval` calls, all in the original order.
- New module helpers are verbatim moves: `createAccessLogLineHandler`, `createKernelLineHandlers` (returns `{dotLine, firewallLine, outboundLine}` — fan-out order preserved at the call site), `createAuthLineHandler`, `createFileChangeLineHandler`, `startLimitPoll`, `startDohPoll`, and `async startVpnPoll` (seeds `handshakeByPublicKey` via `wg show` before arming the interval, awaited by the caller).
- Section-label comments stayed in `streamLiveEvents`; implementation comments (SYN note, seed-map note, poll-window clamp note, `every matching line prints`) traveled with their blocks. Plain-English comments lowercased; protocol/tag names (DoH, DoT, SSH, WEB, SUDO, FILE, VPN, LIMIT, FW, OUT, PTR, Node, WireGuard) keep real casing.
- `core/system/wireguard.ts`: new `resolvePeerWithPreviousKey` dedups the exact rotate/rollback preamble (`resolvePeer` + `required(peer.preSharedKey)` + `PRESHARED_KEY_PATTERN` check), called inside each `withFileLock` callback so error order is unchanged; peer-name sort now uses shared `compareStrings`; header comment lowercased.
- `core/pure/wireguard.ts`: header and `keep` comments lowercased only.
- Plan review: 4 findings fixed in the plan. Change review round 1: 1 style finding (historical `no longer` wording in the access.log comment) fixed to present tense.
- The roadmap completion-pass status now reads `B1-B23 done` — the full 23-batch series is complete.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: `node --check` clean on the three batch files — command output this session.
- Verified: focused tests pass 42/42 — command output this session.
- Verified: `npm run check` green — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: plan review 4 findings fixed; change review 1 style finding fixed — `.agents/reports/plan-review-core-boring-batch-23.md`, `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 23
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/system/{events,wireguard}.ts, core/pure/wireguard.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-23-events-wireguard.md

## [2026-12-10 13:56] [nxd] [main] core boring batch 22 — system services and public output

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 22 covers `core/system/caddy.ts`, `core/system/command-list.ts` and `core/system/status-page.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-22-system-services.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-22-system-services.md) — owner pre-approved implementation; Complexity 4, plan review ran with 2 low findings, both fixed in the plan (`profileKey` added to couplings, move range corrected to `:125-167`); `check-plan.sh` prints `plan ok`.
- Extract `collectProfileCards`/`stagePublicFonts`/`renderIndexHtml` verbatim out of `buildPublicPage`, and lowercase plain-English comments; every emitted string, file mode, and error stays identical.
- Strict TypeScript typing stays; `PROFILE_TEXT`/`COMMAND_LIST_TEXT` user-facing data untouched.

**Walkthrough Summary**:
- `core/system/status-page.ts` `buildPublicPage` is now flat orchestration (~55 lines): env parse → `requireUser` → `collectProfileCards` → empty-cards `not-found` → `mkdirSync` → `stagePublicFonts` → `renderIndexHtml` + write/chmod → live install → return.
- The three new module helpers are verbatim moves: the profile-card loop (with its `dl`/`sni` validation), the font check + both font copies + chmod loop, and the `@@TABS@@`/`@@CARDS@@` template splice with the `() => tabsHtml` function replacer.
- Plain-English comments lowercased across `status-page.ts`, `caddy.ts`, `command-list.ts`; `updateCaddy` was already flat and needed comments only. `PROFILE_TEXT`, `COMMAND_LIST_TEXT`, `ROOT_DOMAIN`, `GOMAXPROCS`, `ExecError`, `NxdError`, and other technical names keep real casing.
- Plan review: 2 low findings fixed in the plan. Change review round 1: no findings.
- The roadmap completion-pass status now reads `B1-B22 done`.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: `node --check` clean on the three batch files — command output this session.
- Verified: focused tests pass 36/36 — command output this session.
- Verified: `npm run check` green — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: plan review 2 low findings fixed; change review no findings — `.agents/reports/plan-review-core-boring-batch-22.md`, `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 22
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/system/{caddy,command-list,status-page}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-22-system-services.md

## [2026-12-10 13:42] [nxd] [main] core boring batch 21 — backup and recovery operations

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 21 covers `core/system/backups.ts`, `core/system/restore.ts`, `core/system/jobs.ts` and `core/system/updates.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-21-backup-recovery.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-21-backup-recovery.md) — owner pre-approved implementation; Complexity 3, plan review skipped per the Complexity 1-3 rule with the agent checklist run; `check-plan.sh` prints `plan ok`.
- Rename the `DatabaseSync` local, dedup the last-non-empty-line read, and lowercase plain-English comments; mounts, archives, decrypts, extracts, status writes, and check items stay unchanged.
- Strict TypeScript typing stays; no `any` drift and no behavior change.

**Walkthrough Summary**:
- `core/system/restore.ts` renames the read-only `DatabaseSync` local `db` to `database` (`isPreSplitStoreShape`, `prepare`, `close` updated).
- `core/system/backups.ts` gains a module-level `lastNonEmptyLine` helper; `diskFreeLine` and `freeSpaceText` (keeping its `.replace(/ /g, '')`) both use it — identical output.
- Plain-English comments lowercased across `backups.ts`, `restore.ts`, `jobs.ts`; `updates.ts` verified already clean and untouched. `PASS`/`FAIL`/`INFO`, `STORE_SCHEMA`, `SIZE`/`COUNT`/`FREE`/`TS`/`OK`/`ERR`/`MSG`, `.gpg`/`.age`, `gpg`/`age`/`tar`, and `dirent.isDirectory()` keep real casing.
- Change review round 1 found 1 style — one missed spot in `backups.ts` ("A failure only marks"); lowercased.
- The roadmap completion-pass status now reads `B1-B21 done`.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: `node --check` clean on the four batch files — command output this session.
- Verified: focused tests pass 42/42 — command output this session.
- Verified: `npm run check` green — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review 1 style finding, fixed in place — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 21
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/system/{backups,restore,jobs}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-21-backup-recovery.md

## [2026-12-10 13:37] [nxd] [main] core boring batch 20 — check files and status

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 20 covers `core/checks/files.ts`, `core/checks/lists.ts`, `core/checks/since.ts` and `core/checks/status.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-20-check-files-status.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-20-check-files-status.md) — owner pre-approved implementation; Complexity 2, plan review skipped per the Complexity 1-3 rule with the agent checklist run; `check-plan.sh` prints `plan ok`.
- Flatten the `parseSnapshotText` value extraction, rename one `readStore` callback parameter, and lowercase plain-English comments; snapshots, diffs, journal windows, and status parsing stay unchanged.
- Strict TypeScript typing stays; no `any` drift and no behavior change.

**Walkthrough Summary**:
- `core/checks/files.ts` `parseSnapshotText` now computes `rest`, `secondTabIndex`, and `value` as flat statements — identical `{key, value}` output for every line shape (same proven pattern as B17's `parseRateLimitEntries`).
- `core/checks/lists.ts` `readListSourcesStatus` uses `database` instead of `db` inside the `readStore` callback.
- Plain-English comments lowercased across `files.ts`, `lists.ts`, `since.ts`; `status.ts` verified already clean and untouched. `Files`, `Files-status`, `ExecError`, `TS`, `COUNT`, `FREE`, `KEY=value`, `_TRANSPORT=kernel`, and journalctl tokens keep real casing.
- Change review round 1: no findings.
- The roadmap completion-pass status now reads `B1-B20 done`.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: `node --check` clean on the four batch files — command output this session.
- Verified: focused tests pass 19/19 — command output this session.
- Verified: `npm run check` green — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 20
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/checks/{files,lists,since}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-20-check-files-status.md

## [2026-12-10 13:31] [nxd] [main] core boring batch 19 — check probes and machine data

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 19 covers `core/checks/machine.ts`, `core/checks/probes.ts`, `core/checks/ports.ts`, `core/checks/iptag.ts`, plus the shared `DOH_PROBE_QUERY` home in `core/pure/doh.ts` and its consumer `core/profiles/lifecycle.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-19-check-probes-machine.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-19-check-probes-machine.md) — owner pre-approved implementation; Complexity 3, plan review skipped per the Complexity 1-3 rule with the agent checklist run; `check-plan.sh` prints `plan ok`.
- Share the fixed DoH probe query via `core/pure/doh.ts`, flatten `processCommandName`'s tail ternary, move `pid` below its digit guard, and swap the ports-suffix `reduce` for `map`+`join`; lowercase plain-English comments.
- Strict TypeScript typing stays; probe arguments, parsers, cache behavior, and rendered output are unchanged.

**Walkthrough Summary**:
- `core/pure/doh.ts` gains `DOH_PROBE_QUERY` (the base64url `example.com` A query); `core/checks/probes.ts` and `core/profiles/lifecycle.ts` (`PROBE_QUERY = `dns=${DOH_PROBE_QUERY}``) build byte-identical URLs from it — the local literal copies are gone.
- `core/checks/machine.ts` `processCommandName` now uses two guard clauses instead of a nested ternary; `findTopProcess` computes `pid` only after the digit guard.
- `core/checks/probes.ts` `findUnexpectedListeningPorts` builds the UNEXPECTED suffix with `map`+`join('')` — same sorted `portKey ` strings, same empty case.
- Plain-English comments lowercased across `machine.ts`, `probes.ts`, `ports.ts`, `iptag.ts`; `MemAvailable`, `DoH`, `DoT`, `DNSSEC`, `UFW`, `UNEXPECTED`, operator names, and other technical names keep real casing.
- Change review round 1 found 1 style — two missed spots in `ports.ts` ("One journal fetch", "Throws ExecError"); both lowercased.
- The roadmap completion-pass status now reads `B1-B19 done`.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: `node --check` clean on all six touched files — command output this session.
- Verified: focused tests pass 55/55 — command output this session.
- Verified: `npm run check` green — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review 1 style finding, fixed in place — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 19
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/checks/{machine,probes,ports,iptag}.ts, core/pure/doh.ts, core/profiles/lifecycle.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-19-check-probes-machine.md

## [2026-12-10 13:16] [nxd] [main] core boring batch 18 — check collectors

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 18 covers `core/checks/check.ts`, `core/checks/details.ts`, `core/checks/domain.ts` and `core/checks/profile.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-18-check-collectors.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-18-check-collectors.md) — owner pre-approved implementation; Complexity 2, plan review skipped per the Complexity 1-3 rule with the agent checklist run; `check-plan.sh` prints `plan ok`.
- Comment-only cleanup: lowercase the remaining capitalized plain-English comments; probes, store reads, check rows, and rendered output stay unchanged.
- Strict TypeScript typing stays; no `any` drift and no probe, row, or message change.

**Walkthrough Summary**:
- Plain-English comments lowercased across `check.ts` and `domain.ts` — probe comments, the Bundle row drift note, and header prose; `details.ts` and `profile.ts` were already clean and untouched.
- Technical names keep real casing: `MemAvailable`, `DoH`, `DoT`, `DNS`, `DNSSEC`, `SSD`, `CPU`, `MANIFEST`, `SafeSearch`, `Disk`.
- Change review round 1 found 1 low — two missed spots (`check.ts` "Any drift", `domain.ts` "An `answer`"); both lowercased, no re-review needed for a comment-only low.
- The roadmap completion-pass status now reads `B1-B18 done`.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: `node --check` clean on the touched files — command output this session.
- Verified: focused tests pass 59/59 — command output this session.
- Verified: `npm run check` green — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review 1 low finding, fixed in place — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 18
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/checks/{check,domain}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-18-check-collectors.md

## [2026-12-10 13:20] [nxd] [main] core boring batch 17 — rate and usage data

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 17 covers `core/dnsdist/ratelimit.ts`, `core/dnsdist/stats.ts`, `core/dnsdist/usage.ts` and `core/system/status-stats.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-17-rate-usage-data.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-17-rate-usage-data.md) — owner pre-approved implementation; Complexity 3, plan review skipped per the Complexity 1-3 rule with the agent checklist run; `check-plan.sh` prints `plan ok`.
- Flatten the nested value parse in `parseRateLimitEntries` and lowercase plain-English comments; the plan's second simplification was reverted after review proved it changed behavior.
- Strict TypeScript typing stays; no `any` drift and no file read, aggregation, retention rule, stats.json output, or error change.

**Walkthrough Summary**:
- `core/dnsdist/ratelimit.ts` `parseRateLimitEntries` now computes `remainder`, `secondEqualsIndex`, and `value` as flat statements instead of nested `if` blocks; `{key, value}` output is identical for every line shape.
- Change review round 1 caught that `num: parseLeadingNumber(value)` was not identical to `parseLeadingNumber(`${value} ${key}`)`: `parseLeadingNumber` skips leading whitespace, so an empty value with a digit-leading key parsed the key's digits. The combined-string parse was restored; the plan was updated to record the revert.
- Plain-English comments lowercased across `ratelimit.ts`, `stats.ts`, `usage.ts`, and `status-stats.ts`; `_all`, `DoH`, `dnsdist`, `maintenance()`, `NxdError`, `accountId`, and other technical names keep their real casing.
- The roadmap completion-pass status now reads `B1-B17 done`.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: `node --check` clean on all four batch files — command output this session.
- Verified: focused tests pass 31/31 — command output this session.
- Verified: `npm run check` green after editing — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 found 1 medium (reverted), round 2 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 17
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/dnsdist/{ratelimit,stats,usage}.ts, core/system/status-stats.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-17-rate-usage-data.md

## [2026-12-10 13:01] [nxd] [main] core boring batch 16 — dnsdist service operations

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 16 covers `core/dnsdist/dnsdist.ts`, `core/dnsdist/certs.ts`, `core/dnsdist/debug.ts` and `core/dnsdist/limits.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-16-dnsdist-service-operations.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-16-dnsdist-service-operations.md) — owner pre-approved implementation; Complexity 3, plan review skipped per the Complexity 1-3 rule with the agent checklist run; `check-plan.sh` prints `plan ok`.
- Use full-word names inside store callbacks and lowercase plain-English comments; the limit map stays a one-line `new Map(rows.map(...))` because it already reads clearer than a loop.
- Strict TypeScript typing stays; no `any` drift and no command, install, store row, transaction, audit text, error kind or message, restart, or file-mode change.

**Walkthrough Summary**:
- `core/dnsdist/debug.ts` `writeStore` callback parameter `db` is now `database`; `deleteDebugRows`/`insertDebugRow` calls updated.
- `core/dnsdist/limits.ts` `readStore` and `writeStore` callback parameters `db` are now `database`; `getAccountRow`/`getUserRow`/`deleteLimitRow`/`setLimitRow` calls updated. `readLimitMap` keeps its one-line map construction per the plan.
- Plain-English comments lowercased across the four files, including sentence starts after periods and doc-comment verbs; identifiers, command names, file names, dnsdist/DoT/DoH terms, owner and group names, and technical names keep their real casing.
- The roadmap completion-pass status now reads `B1-B16 done`.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: `node --check` clean on all four batch files — command output this session.
- Verified: focused tests pass 19/19 — command output this session.
- Verified: `npm run check` green after editing — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 16
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/dnsdist/{dnsdist,certs,debug,limits}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-16-dnsdist-service-operations.md

## [2026-12-10 12:58] [nxd] [main] core boring batch 15 — profiles and profile access

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 15 covers `core/profiles/lifecycle.ts`, `core/profiles/mobileconfig.ts`, `core/dnsdist/doh.ts` and `core/dnsdist/dot.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-15-profiles-profile-access.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-15-profiles-profile-access.md) — owner pre-approved implementation; Complexity 4, plan review round 1 no findings; `check-plan.sh` prints `plan ok`.
- Share the fixed DoH probe query as one constant, use direct guard clauses for the name validators, full-word database names inside store callbacks, and lowercase plain-English comments.
- Strict TypeScript typing stays; no `any` drift and no validation rule, store row, transaction, audit text, error kind or message, probe URL, wire format, or ordering change.

**Walkthrough Summary**:
- `core/profiles/lifecycle.ts` gains a `PROBE_QUERY` constant for the fixed `dns=AAABAAABAAAAAAAAB2V4YW1wbGUDY29tAAABAAE` probe query; the probe URL and the curl-shaped `ExecError` argv both build from it, keeping the final strings byte-identical.
- The name-validation check is now a direct `!isValidAccountId(account) || !isValidUserName(user) || !isValidName(profile)` guard instead of a negated `&&` chain; same validators, same order, same error.
- Every `readStore`/`writeStore` callback parameter named `db` is now `database`, including the `opts.checks` type signature.
- `core/dnsdist/doh.ts`, `core/dnsdist/dot.ts` and `core/profiles/mobileconfig.ts` got comment-only lowercase sweeps; wire-format comments keep their technical content (labels, flags, counts) in lowercase prose.
- The roadmap completion-pass status now reads `B1-B15 done`.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: `node --check` clean on all four batch files — command output this session.
- Verified: focused tests pass 37/37 — command output this session.
- Verified: `npm run check` green after editing — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 15
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/profiles/{lifecycle,mobileconfig}.ts, core/dnsdist/{doh,dot}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-15-profiles-profile-access.md

## [2026-12-10 12:50] [nxd] [main] core boring batch 13 — accounts and partners

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 13 covers `core/accounts/accounts.ts`, `core/accounts/lifecycle.ts`, `core/partners/partners.ts` and `core/partners/lifecycle.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-13-accounts-partners.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-13-accounts-partners.md) — owner pre-approved implementation; Complexity 3, plan review skipped per the Complexity 1-3 rule with the agent checklist run; `check-plan.sh` prints `plan ok`.
- Use full-word database names inside store callbacks, build the delete-account user suffix with a plain joined string, and lowercase plain-English comments.
- Strict TypeScript typing stays; no `any` drift and no validation rule, store row, transaction, audit text, error kind or message, summary field, or ordering change.

**Walkthrough Summary**:
- Every `readStore`/`writeStore` callback parameter named `db` is now `database` across the four files, with the row calls inside updated to match.
- `deleteAccount`'s conflict message now builds the user suffix with `users.join(' ') + ' '` instead of mapping each name to a trailing-space string; the message text is byte-identical because the branch only runs when users exist.
- Plain-English comments were lowercased, including sentence starts after periods and doc-comment verbs like `Adds`/`Sets`/`Deletes`/`Data`; identifiers and technical names keep their real casing.
- The roadmap completion-pass status now reads `B1-B13 and B14 done`.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: `node --check` clean on all four batch files — command output this session.
- Verified: focused tests pass 21/21 — command output this session.
- Verified: `npm run check` green after editing — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 13
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/accounts/{accounts,lifecycle}.ts, core/partners/{partners,lifecycle}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-13-accounts-partners.md

## [2026-12-10 12:47] [nxd] [main] core boring batch 12 — network update jobs

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 12 covers `core/lists/fetch.ts`, `core/dnsdist/safesearch.ts`, `core/system/safesearch.ts` and `core/system/dyndns.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-12-network-update-jobs.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-12-network-update-jobs.md) — owner pre-approved implementation; Complexity 3, plan review skipped per the Complexity 1-3 rule with the agent checklist run; `check-plan.sh` prints `plan ok`.
- Pass the list-row reader directly instead of wrapping it, build the SafeSearch address set in a plain loop, use full-word database names, and lowercase plain-English comments.
- Strict TypeScript typing stays; no `any` drift and no fetch, redirect, file, store row, audit text, dig argument, SafeSearch row, DynHost request, log line, or error change.

**Walkthrough Summary**:
- `updateLists` now passes `listListSourceRows` directly to both `readStore` calls and names the open store `database`; the catalog sync, per-URL fetch loop, health guards, orphan sweep, and blocklist rebuild are unchanged.
- `resolveSafeSearchAddresses` fills a `Set` in a plain loop and returns the sorted unique addresses exactly as before.
- `updateSafeSearchAddresses` names its store callback parameter `database`.
- Plain-English comments were lowercased across the four files; identifiers, URLs, header names, and technical terms keep their real casing.
- The roadmap completion-pass status now reads `B1-B12 and B14 done`.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: `node --check` clean on all four batch files — command output this session.
- Verified: focused tests pass 40/40 — command output this session.
- Verified: `npm run check` green after editing — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 12
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/lists/fetch.ts, core/dnsdist/safesearch.ts, core/system/{safesearch,dyndns}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-12-network-update-jobs.md

## [2026-12-10 12:35] [nxd] [main] core boring batch 11 — list rules and catalogs

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 11 covers `core/lists/blocklist.ts`, `core/lists/sources.ts`, `core/lists/whitelist.ts` and `core/lists/provenance.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-11-list-rules-catalogs.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-11-list-rules-catalogs.md) — owner pre-approved implementation; Complexity 4 with independent plan review round 1 no findings; `check-plan.sh` prints `plan ok`.
- Turn `buildBlocklistEntries` into a named generator, read the ancestor stack top once in the merge loop, drop the catalog restatement comment, and lowercase plain-English comments.
- Strict TypeScript typing stays; no `any` drift and no list file, store row, CDB record, stats counter, sort order, error, or file-format change.

**Walkthrough Summary**:
- `buildBlocklistEntries` is now a named `function*` generator instead of an arrow function that returned an inner `createEntryGenerator()` closure; the temporary sort database, transaction, merge query, yield shape, and cleanup are unchanged.
- The ancestor-stack loop keeps one `ancestor` local read from `ancestorStack.at(-1)` and pops while it is not a domain ancestor of the current row; the effective below-mask math is the same.
- `sources.ts` lost the comment that restated the URL→category map and the parenthetical about the removed unfiltered profile; `buildListFileName` and `PROFILE_CATEGORY_SETS` are untouched.
- `db` became `database` in the store callback; plain-English comments were lowercased in all four files while identifiers and technical names keep their real casing.
- The roadmap completion-pass status now reads `B1-B11 and B14 done`.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: plan review round 1 no findings — subagent return this session.
- Verified: `node --check` clean on all four batch files — command output this session.
- Verified: focused tests pass 29/29 — command output this session.
- Verified: `npm run check` green after editing — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 11
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/lists/{blocklist,sources,whitelist,provenance}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-11-list-rules-catalogs.md

## [2026-12-10 12:14] [nxd] [main] core boring batch 14 — user records and lifecycle

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 14 covers `core/users/users.ts`, `core/users/lifecycle.ts`, `core/users/own-domains.ts` and `core/users/users-cdb.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-14-user-records-lifecycle.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-14-user-records-lifecycle.md) — owner pre-approved implementation; Complexity 5 with independent plan review rounds 1-3; `check-plan.sh` prints `plan ok`.
- Share one internal helper for the stats and threat-log flag writes, return own-domain targets directly, simplify the rule-cap check and sort comparator, flatten the qps parser, and use full-word database names.
- Strict TypeScript typing stays; no `any` drift and no store row, audit text, error, own-domain rule, CDB key/value, record order, duplicate-key, path, or format change.

**Walkthrough Summary**:
- `setUserStats` and `setUserThreatlog` now share one internal `setUserProfileFlag` helper; the mode check, user-existence check, flag write, audit line, and off-mode row cleanup run in the same order with the same texts.
- `resolveOwnTarget` returns a complete target object from each branch instead of mutating a default object; the validation order is unchanged.
- The rule-cap check is a direct `>=` comparison, the sort comparator uses one `ownDomainKindOrder` helper, and `parseQpsLimit` uses early returns.
- Store callback parameters use `database` instead of `db` across the four files.
- Plain-English comments were lowercased, including sentence starts after periods; identifiers and technical names keep their real casing.
- The roadmap completion-pass status now reads `B1-B10 and B14 done`.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: plan review round 3 no findings — `.agents/reports/plan-review-core-boring-batch-14.md` this session.
- Verified: `node --check` clean on all four batch files — command output this session.
- Verified: focused tests pass 44/44 — command output this session.
- Verified: `npm run check` green after editing — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 2 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 14
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/users/{users,lifecycle,own-domains,users-cdb}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-14-user-records-lifecycle.md
**Git Context**: `6bc82a5` clarify cdb build flow (head before this batch)
**Cycle**: Started 2026-12-10 11:45; Finished -; Plan rounds 3; Change rounds 2; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-10 11:34] [nxd] [main] core boring batch 10 — cdb build and decisions

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 10 covers `core/cdb/write.ts`, `core/cdb/bundle.ts`, `core/cdb/decide.ts`, plus the shared file helper and installer contracts they now reuse.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-10-cdb-build-decisions.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-10-cdb-build-decisions.md) — owner pre-approved implementation; Complexity 5 with independent plan review rounds 1-3; `check-plan.sh` prints `plan ok`.
- Widen the shared atomic writer for binary data, reuse the existing dnsdist-owned installer for bundle files, keep one directory-install helper, and flatten record counting and version pruning.
- Strict TypeScript typing stays; no `any` drift and no cdb byte, bundle layout, manifest, verification, pruning, lock, decision, error, output, export, path, or format change.

**Walkthrough Summary**:
- `atomicWrite` now accepts `string | Uint8Array`; `writeCdbImage` uses it instead of keeping a second binary copy of the same temporary-write logic.
- `publishBundle` reuses `installDnsdistOwnedFile` for supplied files and MANIFEST, and uses one local helper for the two bundle directory installs.
- Bundle verification counts records with iterator `reduce`; version pruning uses a plain loop before the same descending sort.
- 27 plain-English comments were lowercased across the cdb files; the dnsdist header now names bundle publishing as an installer caller.
- Matching KI rows now describe the widened atomic writer and the shared installer accurately.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: plan review round 3 no findings — `.agents/reports/plan-review-core-boring-batch-10.md` this session.
- Verified: `node --check` clean on all changed source files — command output this session.
- Verified: focused tests pass 51/51 — command output this session.
- Verified: `npm run check` green after editing — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 10
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/cdb/{bundle,decide,write}.ts, core/dnsdist/dnsdist.ts, core/runtime/fsx.ts, docs/ki/core/01-shared-core.md, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-10-cdb-build-decisions.md
**Git Context**: `d8a6cb8` clean cdb format comments (head before this batch)
**Cycle**: Started 2026-12-10 10:39; Finished -; Plan rounds 3; Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-10 10:39] [nxd] [main] core boring batch 9 — cdb format

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 9 covers `core/cdb/names.ts`, `core/cdb/records.ts` and `core/cdb/read.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-9-cdb-format.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-9-cdb-format.md) — owner pre-approved implementation; Complexity 1 means no independent plan review; `check-plan.sh` prints `plan ok`.
- These are low-level binary wire-format files and their structure is already explicit, so this batch only lowercases plain-English comments.
- Strict TypeScript typing stays; no `any` drift and no cdb byte, wire, lookup, corruption, error, output, export, path, or format change.

**Walkthrough Summary**:
- No structural code edit was made; the wire-format parsing, encoding, probing, iteration, and tolerant header counting were already explicit.
- 19 plain-English comments were lowercased across the three files.
- DNS, cdb, Lua, file names, identifiers, byte-format labels, and technical names keep their real casing.
- All cdb bytes, lookup behavior, corruption handling, error text, exported names, and return values stay untouched.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: the existing cdb tests cover wire names, user records, lookup, iteration, corruption, and header counts — `tests/core/cdb/` test files read this session.
- Verified: `node --check` clean on all three batch files — command output this session.
- Verified: focused tests pass 20/20 — command output this session.
- Verified: `npm run check` green after editing — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 9
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/cdb/{names,records,read}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-9-cdb-format.md
**Git Context**: `7fb345d` clarify store policy tables (head before this batch)
**Cycle**: Started 2026-12-10 10:39; Finished -; Plan rounds 0 (Complexity 1, plan review skipped); Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-10 06:39] [nxd] [main] core boring batch 8 — store policy tables

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 8 covers `core/store/tables/debug.ts`, `core/store/tables/limits.ts` and `core/store/tables/own-domains.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-8-store-policy-tables.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-8-store-policy-tables.md) — owner pre-approved implementation; Complexity 2 means no independent plan review; `check-plan.sh` prints `plan ok`.
- Rename standalone internal database parameters to full words, flatten the own-domain selector return, and lowercase plain-English comments.
- Strict TypeScript typing stays; no `any` drift and no SQL, schema, row, error, output, export, path, or format change.

**Walkthrough Summary**:
- Standalone internal `db` parameters now use the full word `database` in all three table files; the edit used a word boundary, so unrelated names stayed untouched.
- `validateOwnRuleSelector` now returns its empty case in a plain guard before returning the rule object.
- 7 plain-English comments were lowercased in `limits.ts` and `own-domains.ts`; SQL terms, filenames, identifiers, and technical names keep their real casing.
- Exact SQL text, parameter order, row order, exported names, validation, and error text stay untouched.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: the existing SQLite tests cover debug, limit, own-domain, insert, count, and delete-row behavior — `tests/core/store/db.test.ts` read this session.
- Verified: `node --check` clean on all three batch files — command output this session.
- Verified: focused tests pass 19/19 — command output this session.
- Verified: `npm run check` green after editing — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 8
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/store/tables/{debug,limits,own-domains}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-8-store-policy-tables.md
**Git Context**: `e0c9f26` clarify store identity tables (head before this batch)
**Cycle**: Started 2026-12-10 06:39; Finished -; Plan rounds 0 (Complexity 2, plan review skipped); Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-10 06:25] [nxd] [main] core boring batch 7 — store identity tables

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 7 covers `core/store/tables/accounts.ts`, `core/store/tables/users.ts` and `core/store/tables/partners.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-7-store-identity-tables.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-7-store-identity-tables.md) — owner pre-approved implementation; Complexity 2 means no independent plan review; `check-plan.sh` prints `plan ok`.
- Rename internal database parameters to full words, make profile filtering and credential validation more explicit, and lowercase plain-English comments.
- Strict TypeScript typing stays; no `any` drift and no SQL, schema, row, error, output, export, path, or format change.

**Walkthrough Summary**:
- Internal `db` parameters now use the full word `database` in all three table files.
- `listProfileRows` builds its SQL filter with a default value and one plain `if` step.
- `updateProfileCredentialField` keeps its runtime guard through one small accepted-field constant; direct comparisons cannot pass strict TypeScript because the parameter is already typed as the union.
- 9 plain-English comments were lowercased across the three files; SQL terms, filenames, identifiers, and technical names keep their real casing.
- Exact SQL text, parameter order, row order, exported names, and error text stay untouched.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: the existing SQLite tests cover account, user, profile, partner, stats, and credential-row behavior — `tests/core/store/db.test.ts` read this session.
- Verified: `node --check` clean on all three batch files — command output this session.
- Verified: focused tests pass 19/19 — command output this session.
- Verified: `npm run check` green after editing — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 2 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 7
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/store/tables/{accounts,users,partners}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-7-store-identity-tables.md
**Git Context**: `2eebfaa` clarify store publish flow (head before this batch)
**Cycle**: Started 2026-12-10 06:25; Finished -; Plan rounds 0 (Complexity 2, plan review skipped); Change rounds 2; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-10 06:07] [nxd] [main] core boring batch 6 — store publish path

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 6 covers `core/store/publish.ts`, `core/store/tables/lists.ts` and `core/store/tables/safesearch.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-6-store-publish-path.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-6-store-publish-path.md) — owner pre-approved implementation; independent plan review round 2 had no findings; `check-plan.sh` prints `plan ok`.
- Share exact temporary-directory cleanup, remove duplicated entry construction and one extra generator wrapper, flatten small logic, and lowercase plain-English comments.
- Strict TypeScript typing stays; no `any` drift and no bundle, publish, audit, schema, row, error, output, export, path, cleanup, or format change.

**Walkthrough Summary**:
- `collectSampledEntries` is now one direct generator; lazy evaluation, sample order, yielded order, and the sample limit stay unchanged.
- `withTemporaryDirectory` now owns the exact temporary-directory cleanup pattern inside `publish.ts`; prefixes, write order, publish order, and cleanup timing stay unchanged.
- `buildUsersAndConfigCdbInputs` removes the duplicated users/config entry construction while keeping the original build order.
- `publishFullCdbBundle` uses `return await` so the database still closes only after publishing finishes.
- `buildConfigCdbEntries` builds `statkeys` in one plain loop; `syncListSourceRows` uses a guard-style missing-source branch.
- 12 plain-English comments were lowercased across the three files; identifiers, SQL terms, file names, and technical names keep their real casing.
- Publish member arrays stay explicit because their order is intentional and differs from write order.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: plan review round 2 no findings — `.agents/reports/plan-review-core-boring-batch-6.md` this session.
- Verified: existing publish tests inspect the exact `statkeys` value and bundle files — `tests/core/store/publish.test.ts` read this session.
- Verified: `node --check` clean on all three batch files — command output this session.
- Verified: focused tests pass 32/32 — command output this session.
- Verified: `npm run check` green after editing — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 6
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/store/publish.ts, core/store/tables/{lists,safesearch}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-6-store-publish-path.md
**Git Context**: `b7f6236` clarify store engine flow (head before this batch)
**Cycle**: Started 2026-12-10 06:07; Finished -; Plan rounds 2 (Complexity 5, plan review run); Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-10 05:51] [nxd] [main] core boring batch 5 — store engine

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 5 covers `core/store/db.ts`, `core/store/schema.ts`, `core/store/guards.ts` and `core/store/rows.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-5-store-engine.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-5-store-engine.md) — owner pre-approved implementation; Complexity 3 means no independent plan review; `check-plan.sh` prints `plan ok`.
- Flatten one legacy-shape check, keep the explicit row-insert code unchanged, and lowercase plain-English comments.
- Strict TypeScript typing stays; no `any` drift and no schema, migration, permission, transaction, backup, row, error, output, export, or format change.

**Walkthrough Summary**:
- `isPreSplitStoreShape` now reads the legacy limits-key row into a named constant before the early return.
- The explicit repeated row-insert blocks stay unchanged; no new abstraction was added.
- `guards.ts` already had no comment or control-flow cleanup to make.
- 12 plain-English comments were lowercased across `db.ts`, `schema.ts` and `rows.ts`; identifiers, SQL terms, and technical names keep their real casing.
- Schema text and order, migrations, orphan sweep, permissions, transaction order, backup behavior, row order, and error text stay untouched.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: the existing store tests use real SQLite files and cover the refusal, migration, transaction, permission, and row swap paths — `tests/core/store/db.test.ts` read this session.
- Verified: `node --check` clean on all four batch files — command output this session.
- Verified: focused tests pass 19/19 — command output this session.
- Verified: `npm run check` green after editing — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 5
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/store/{db,schema,rows}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-5-store-engine.md
**Git Context**: `af05779` flatten pure helper control flow (head before this batch)
**Cycle**: Started 2026-12-10 05:51; Finished -; Plan rounds 0 (Complexity 3, plan review skipped); Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-10 00:01] [nxd] [main] core boring batch 4 — pure shared helpers

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 4 covers `core/pure/validate.ts`, `core/pure/format.ts` and `core/pure/doh.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-4-pure-shared-helpers.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-4-pure-shared-helpers.md) — owner pre-approved implementation; Complexity 3 means no independent plan review; `check-plan.sh` prints `plan ok`.
- Build one user-visible row in plain steps, make field and regex-rule construction explicit, and lowercase plain-English comments.
- Strict TypeScript typing stays; no `any` drift and no validation, parsing, number, date, URL, output, export, or format change.

**Walkthrough Summary**:
- `listsRowText` now builds the row in straight steps: age, domain count, base row, failed count, stale count.
- `splitFields` now uses an explicit last-field branch and a plain present/missing branch; the returned arrays are unchanged.
- `parseOwnDomain` now builds its exact or regex pattern in a named local before the returned object; the pattern text is unchanged.
- 57 plain-English comments were lowercased across the three files; identifiers, output labels, and technical names keep their real casing.
- Exact numeric, regex, Unicode, DNS, date, URL, validation, and output semantics stay untouched.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: the existing pure-helper tests pin `splitFields` arrays and `listsRowText` output — `tests/core/pure/format.test.ts` read this session.
- Verified: `node --check` clean on all three batch files — command output this session.
- Verified: focused tests pass 31/31 — command output this session.
- Verified: `npm run check` green after editing — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 4
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/pure/{validate,format,doh}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-4-pure-shared-helpers.md
**Git Context**: `2c49ef1` refactor process and file primitives (head before this batch)
**Cycle**: Started 2026-12-10 00:01; Finished -; Plan rounds 0 (Complexity 3, plan review skipped); Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 23:30] [nxd] [main] core boring batch 3 — process and file primitives

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 3 covers `core/runtime/exec.ts`, `core/runtime/exec-pipe.ts`, `core/runtime/exec-stream.ts` and `core/runtime/fsx.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-3-process-file-primitives.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-3-process-file-primitives.md) — owner pre-approved implementation; independent plan review round 2 had no findings; `check-plan.sh` prints `plan ok`.
- Remove a partial-object type cast, flatten nested stream-mode choices, make stale lock removal explicit, and lowercase plain-English comments.
- Strict TypeScript typing stays; no `any` drift and no process, pipe, stream, lock, error, timeout, output, export, or format change.

**Walkthrough Summary**:
- `launchChild` now builds one complete typed object literal; `Promise.withResolvers` supplies the `done` promise before the literal exists.
- Pipe stdin/stdout mode selection now uses defaults plus explicit `if` statements instead of nested ternaries; the truth table is unchanged.
- Middle-stage merged stderr is selected once and reused for piping and teardown.
- Lock reclaim now computes the read-only `lockCanBeReclaimed` precondition separately, then calls `forceRemoveFile` as a visible mutation step.
- 31 plain-English comments were lowercased across the four files; identifiers, output labels, and technical names keep their real casing.
- `exec-stream.ts` needed only the comment casing edit; its control flow was already flat.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: plan review round 2 no findings — `.agents/reports/plan-review-core-boring-batch-3.md` this session.
- Verified: the pinned Node runtime exposes `Promise.withResolvers` — command output this session.
- Verified: `node --check` clean on all four batch files — command output this session.
- Verified: focused tests pass 38/38 — command output this session.
- Verified: `npm run check` green after editing — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 3
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/runtime/{exec,exec-pipe,exec-stream,fsx}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-3-process-file-primitives.md
**Git Context**: `097d2a8` refactor command runtime comments (head before this batch)
**Cycle**: Started 2026-12-09 23:30; Finished -; Plan rounds 2 (Complexity 4, plan review run); Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 23:19] [nxd] [main] core boring batch 2 — command runtime

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 2 covers `core/runtime/cli.ts`, `core/runtime/context.ts` and `core/runtime/config.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-2-command-runtime.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-2-command-runtime.md) — owner pre-approved implementation; `check-plan.sh` prints `plan ok`.
- Lowercase plain-English comments in the three command-runtime files and mark Batch 2 in the roadmap.
- Strict TypeScript typing stays; no `any` drift and no behavior, output, path, export, or format change.

**Walkthrough Summary**:
- Lowercased plain-English prose in 18 comments across `cli.ts`, `context.ts` and `config.ts`; identifiers, output labels and technical names keep their real casing.
- The three files already used straight, linear control flow, so no structural edit was needed.
- No exported-name, input, confirmation, realpath, error, EPIPE, sudo, path, parse, merge, output, or type change.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: owner confirmed the main target is straight, linear, explicit boring code — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: `node --check` clean on all three batch files — command output this session.
- Verified: focused tests pass 7/7 — command output this session.
- Verified: `npm run check` green after editing — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 2
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/runtime/{cli,context,config}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-2-command-runtime.md
**Git Context**: `d631f9d` start core boring-code pass (head before this batch)
**Cycle**: Started 2026-12-09 23:19; Finished -; Plan rounds 0 (Complexity 1, plan review skipped); Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 23:03] [nxd] [main] core boring batch 1 — runtime base

**Objective & Rationale**: owner request — continue the zero-behavior core readability cleanup with stricter attention to lowercase comments, plain structure, dead code, and unnecessary abstraction; Batch 1 covers `core/runtime/node.ts`, `core/runtime/errors.ts`, `core/runtime/bin.ts` and `core/runtime/signals.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-1-runtime-base.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-1-runtime-base.md) — owner pre-approved implementation; `check-plan.sh` prints `plan ok`.
- Lowercase the remaining plain-English comments in the runtime base files and record the follow-up series in `docs/plans/roadmap.md`.
- Strict TypeScript typing stays; no `any` drift and no behavior, output, path, export, or format change.

**Walkthrough Summary**:
- Lowercased two plain-English comment starts in `core/runtime/signals.ts`; `node.ts`, `errors.ts` and `bin.ts` already had no comment cleanup left.
- Recorded the boring-code completion pass in the roadmap with the full target: straight, linear, explicit code, guard clauses, full-word names, small focused modules, no nested ternaries, dense chains, hidden behavior or clever shortcuts.
- No exported-name, signal, exit-code, cleanup, path, error, output, or type change.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: owner clarified that `nxd` keeps strict TypeScript types — owner message this session.
- Verified: owner confirmed the main target is straight, linear, explicit boring code — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: baseline `npm run check` passed before editing — typecheck + lint + prettier + 803/803 tests, command output this session.
- Verified: `node --check` clean on all four batch files — command output this session.
- Verified: focused tests pass 8/8 — command output this session.
- Verified: `npm run check` green after editing — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 2 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 1
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/runtime/signals.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-1-runtime-base.md
**Git Context**: `9d90f42` finalize legacy key cleanup (head before this batch)
**Cycle**: Started 2026-12-09 23:03; Finished -; Plan rounds 0 (Complexity 1, plan review skipped); Change rounds 2; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 22:07] [nxd] [main] core style batch 22 — system services and public output

**Objective & Rationale**: owner request — continue the 23-batch zero-behavior cleanup of `core/`; Batch 22 covers the three files `core/system/caddy.ts`, `core/system/command-list.ts` and `core/system/status-page.ts`.

**Implementation Plan Summary**:
- Plan: [core-style-batch-22-system-services-and-public-output.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-22-system-services-and-public-output.md) — owner pre-approved implementation.
- Tightens the three file headers keeping every fact, and hoists the `asObject`/`numberOrNull`/`stringOrNull` helpers out of `parseCaddyLogEntry` to module level.
- Marks Batch 22 as in progress in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Implemented the cleanup with no exported-name, emit-line, argv/env, mode, path, HTML, error, output, or `COMMAND_LIST_TEXT` change.
- Tightened the three file headers keeping every fact; all useful spec comments kept; the log-entry field picks read as module-level helpers.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `node --check` clean on all three files — command output this session.
- Verified: focused tests pass 33/33 — command output this session.
- Verified: `npm run check` green — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; owner waived Finnish walkthroughs for the remaining batches — use short plain-English summaries; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 22
- [x] `npm run check` green
- [x] change review
- [x] handoff with walkthrough
- [ ] commit + push

**Blockers**: None

**Files Modified**: core/system/{caddy,command-list,status-page}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-22-system-services-and-public-output.md
**Git Context**: `cae7950` refactor backup operations (head)
**Cycle**: Started 2026-12-09 22:07; Finished -; Plan rounds 0 (Complexity 3, plan review skipped); Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 21:57] [nxd] [main] core style batch 21 — backup and recovery operations

**Objective & Rationale**: owner request — continue the 23-batch zero-behavior cleanup of `core/`; Batch 21 covers the four backup and recovery files `core/system/backups.ts`, `core/system/restore.ts`, `core/system/jobs.ts` and `core/system/updates.ts`.

**Implementation Plan Summary**:
- Plan: [core-style-batch-21-backup-and-recovery-operations.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-21-backup-and-recovery-operations.md) — owner pre-approved implementation; `check-plan.sh` prints `plan ok`.
- Tightens the four file headers keeping every fact, and flattens two conditional picks — the `files.tgz` fail-note pick into `if`/`else if`/`else` and the tag-name accept into `if` guards.
- Marks Batch 21 as in progress in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Implemented the cleanup with no exported-name, path-list, archive/member, job-status KEY=, update-status, output-line, error, or test change.
- Tightened the four file headers keeping every fact; all useful spec comments kept; the `files.tgz` fail-note pick and the tag-name accept read as `if`/`else if`/`else` on the same conditions.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — owner message this session.
- Verified: `node --check` clean on all four files — command output this session.
- Verified: focused tests pass 84/84 — command output this session.
- Verified: `npm run check` green — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; owner waived Finnish walkthroughs for the remaining batches — use short plain-English summaries; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 21
- [x] `npm run check` green
- [x] change review
- [x] handoff with walkthrough
- [ ] commit + push

**Blockers**: None

**Files Modified**: core/system/{backups,restore,jobs,updates}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-21-backup-and-recovery-operations.md
**Git Context**: `e2b4e1a` refactor check files (head)
**Cycle**: Started 2026-12-09 21:57; Finished -; Plan rounds 2 (Complexity 4, independent plan review); Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 21:15] [nxd] [main] core style batch 20 — check files and status

**Objective & Rationale**: owner request — continue the 23-batch zero-behavior cleanup of `core/`; Batch 20 covers the four check files `core/checks/files.ts`, `core/checks/lists.ts`, `core/checks/since.ts` and `core/checks/status.ts`.

**Implementation Plan Summary**:
- Plan: [core-style-batch-20-check-files-and-status.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-20-check-files-and-status.md) — owner pre-approved implementation; `check-plan.sh` prints `plan ok`.
- Tightens the four file headers keeping every fact, and flattens the one conditional-ternary spot — the `changes` pick in `writeFileCheckResult` — into `if`/`else` style.
- Marks Batch 20 as in progress in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Implemented the cleanup with no exported-name, snapshot/diff/file-name/status/window/list-classification/KEY=-parse, path, credential, file-format, error, output, or test change.
- Tightened the four file headers keeping every fact; all useful spec comments kept; the `changes` pick reads as `if`/`else` on the same condition.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — owner message this session.
- Verified: `node --check` clean on all four files — command output this session.
- Verified: focused tests pass 35/35 — command output this session.
- Verified: `npm run check` green — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 found 1 style header-length issue — `.agents/reports/verification-findings.md` this session.
- Verified: change review round 2 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; owner waived Finnish walkthroughs for the remaining batches — use short plain-English summaries; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 20
- [x] `npm run check` green
- [x] change review
- [x] handoff with walkthrough
- [ ] commit + push

**Blockers**: None

**Files Modified**: core/checks/{files,lists,since,status}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-20-check-files-and-status.md
**Git Context**: `5c92442` refactor check probes (head)
**Cycle**: Started 2026-12-09 21:15; Finished -; Plan rounds 0 (Complexity 2, self-check); Change rounds 2; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 21:07] [nxd] [main] core style batch 19 — check probes and machine data

**Objective & Rationale**: owner request — continue the 23-batch zero-behavior cleanup of `core/`; Batch 19 covers the four check helper files `core/checks/machine.ts`, `core/checks/probes.ts`, `core/checks/ports.ts` and `core/checks/iptag.ts`.

**Implementation Plan Summary**:
- Plan: [core-style-batch-19-check-probes-and-machine-data.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-19-check-probes-and-machine-data.md) — owner pre-approved implementation; `check-plan.sh` prints `plan ok`.
- Tightens the four file headers keeping every fact. Spawned commands and arguments, parse rules, thresholds, port lists, failure values, error propagation and exported names stay unchanged.
- Marks Batch 19 as in progress in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Implemented the cleanup with no exported-name, probe-command/argument, parser input/output, threshold, port-list, failure-value, error or output change.
- Tightened the four file headers keeping every fact; all useful spec comments kept.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — owner message this session.
- Verified: `node --check` clean on all four files — command output this session.
- Verified: focused tests pass 63/63 — command output this session.
- Verified: `npm run check` green — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; owner waived Finnish walkthroughs for the remaining batches — use short plain-English summaries; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 19
- [x] `npm run check` green
- [x] change review
- [x] handoff with walkthrough
- [ ] commit + push

**Blockers**: None

**Files Modified**: core/checks/{machine,probes,ports,iptag}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-19-check-probes-and-machine-data.md
**Git Context**: `cab67b9` refactor check collectors (head)
**Cycle**: Started 2026-12-09 21:07; Finished -; Plan rounds 0 (Complexity 3, self-check); Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 20:50] [nxd] [main] core style batch 18 — check collectors

**Objective & Rationale**: owner request — continue the 23-batch zero-behavior cleanup of `core/`; Batch 18 covers the four check-collector files `core/checks/check.ts`, `core/checks/details.ts`, `core/checks/domain.ts` and `core/checks/profile.ts`.

**Implementation Plan Summary**:
- Plan: [core-style-batch-18-check-collectors.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-18-check-collectors.md) — owner pre-approved implementation; `check-plan.sh` prints `plan ok`.
- Tightens the four file headers keeping every fact; flattens the `upstream` value pick inside `getCheck` into `if`/`else` style. Collected fields, warn names and order, probe sequence, thresholds, output shapes, `NxdError` kinds/messages and exported names stay unchanged.
- Marks Batch 18 as in progress in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Implemented the cleanup with no exported-name, collected-field, warn-name/order, probe-sequence, threshold, output-shape, file-format or error change.
- Tightened the four file headers keeping every fact; rewrote the `upstream` pick as `if`/`else` on the same conditions with the same `unbound`/`fallback`/`none`/`unknown` outcomes and `null` fallbacks.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — owner message this session.
- Verified: `node --check` clean on all four files — command output this session.
- Verified: focused tests pass 80/80 — command output this session.
- Verified: `npm run check` green — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; owner waived Finnish walkthroughs for the remaining batches — use short plain-English summaries; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 18
- [x] `npm run check` green
- [x] change review
- [x] handoff with walkthrough
- [ ] commit + push

**Blockers**: None

**Files Modified**: core/checks/{check,details,domain,profile}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-18-check-collectors.md
**Git Context**: `765cf7f` refactor rate and usage data (head)
**Cycle**: Started 2026-12-09 20:50; Finished -; Plan rounds 0 (Complexity 3, self-check); Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 20:43] [nxd] [main] core style batch 17 — dnsdist rate and usage data

**Objective & Rationale**: owner request — continue the 23-batch zero-behavior cleanup of `core/`; Batch 17 covers the rate-limit and usage files `core/dnsdist/ratelimit.ts`, `core/dnsdist/stats.ts`, `core/dnsdist/usage.ts` and `core/system/status-stats.ts`.

**Implementation Plan Summary**:
- Plan: [core-style-batch-17-dnsdist-rate-and-usage-data.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-17-dnsdist-rate-and-usage-data.md) — owner pre-approved implementation; `check-plan.sh` prints `plan ok`.
- Tightens the file headers keeping every fact; flattens the `value` pick in `parseRateLimitEntries` and the `_all` line pick in `readTodayStatsTotals`; restyles the scoping comment and renames the short `v`/`acc`/`val` locals in `usage.ts`. Parsing, sums, retention, scoping, stats.json shape, error kinds and messages, return shapes and exported names stay unchanged.
- Marks Batch 17 as in progress in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Implemented the cleanup with no exported-name, parsing, aggregation, retention, scoping, stats.json, file-mode, error or output change.
- Tightened the four file headers keeping every fact; flattened the two nested-ternary spots into flat `if` steps with the same conditions and fallbacks; rewrote the scoping comment in contract style and renamed the scoped-limits locals to `entry`/`sum`.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — owner message this session.
- Verified: `node --check` clean on all four files — command output this session.
- Verified: focused tests pass 70/70 — command output this session.
- Verified: `npm run check` green — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; owner waived Finnish walkthroughs for the remaining batches — use short plain-English summaries; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 17
- [x] `npm run check` green
- [x] change review
- [x] handoff with walkthrough
- [ ] commit + push

**Blockers**: None

**Files Modified**: core/dnsdist/{ratelimit,stats,usage}.ts, core/system/status-stats.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-17-dnsdist-rate-and-usage-data.md
**Git Context**: `77c6fcb` refactor dnsdist service operations (head)
**Cycle**: Started 2026-12-09 20:43; Finished -; Plan rounds 0 (Complexity 3, self-check); Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 20:34] [nxd] [main] core style batch 16 — dnsdist service operations

**Objective & Rationale**: owner request — continue the 23-batch zero-behavior cleanup of `core/`; Batch 16 covers the dnsdist service files `core/dnsdist/dnsdist.ts`, `core/dnsdist/certs.ts`, `core/dnsdist/debug.ts` and `core/dnsdist/limits.ts`.

**Implementation Plan Summary**:
- Plan: [core-style-batch-16-dnsdist-service-operations.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-16-dnsdist-service-operations.md) — owner pre-approved implementation; `check-plan.sh` prints `plan ok`.
- Tightens the file headers and contract comments in the four files keeping every fact; command argv, certificate verification order, transactions and audit lines, the RAM-log delete, the `_ip`-only restart, error kinds and messages, return shapes and exported names stay unchanged.
- Marks Batch 16 as in progress in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Implemented the cleanup with no exported-name, command-argv, certificate-verification, transaction, audit, rate-limit, debug, error or output change.
- Tightened headers and comments in `dnsdist.ts`, `certs.ts` and `debug.ts` keeping every fact; `limits.ts` header and comments were already tight — the only code reshape there is the `targetExists` ternary flattened into `if`/`else` with the same lookups and `?? false` fallback.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — owner message this session.
- Verified: `node --check` clean on all four files — command output this session.
- Verified: focused tests pass 32/32 — command output this session.
- Verified: `npm run check` green — 803/803 tests — command output this session.
- Verified: change review round 1 found 1 low work-log status mismatch — `.agents/reports/verification-findings.md` this session.
- Verified: change review round 2 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; owner waived Finnish walkthroughs for the remaining batches — use short plain-English summaries; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 16
- [x] `npm run check` green
- [x] change review
- [x] handoff with walkthrough
- [ ] commit + push

**Blockers**: None

**Files Modified**: core/dnsdist/{dnsdist,certs,debug,limits}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-16-dnsdist-service-operations.md
**Git Context**: `66dac15` refactor profile access (head)
**Cycle**: Started 2026-12-09 20:34; Finished -; Plan rounds 0 (Complexity 3, self-check); Change rounds 2; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 20:26] [nxd] [main] core style batch 15 — profiles and profile access

**Objective & Rationale**: owner request — continue the 23-batch zero-behavior cleanup of `core/`; Batch 15 covers the profile files `core/profiles/lifecycle.ts`, `core/profiles/mobileconfig.ts`, `core/dnsdist/doh.ts` and `core/dnsdist/dot.ts`.

**Implementation Plan Summary**:
- Plan: [core-style-batch-15-profiles-and-profile-access.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-15-profiles-and-profile-access.md) — owner pre-approved implementation, commit and push; `check-plan.sh` prints `plan ok`.
- Tightens the file headers in `lifecycle.ts`, `doh.ts` and `dot.ts` keeping every fact; `mobileconfig.ts`'s header is already tight; no code reshape — exported names, stored rows, transactions, rollback region, probes, credentials, wire bytes, XML bytes, errors and output stay unchanged.
- Marks Batch 15 as in progress in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Implemented the cleanup with no exported-name, store, lifecycle, credential, probe, wire-format, mobileconfig-byte, error or output change.
- Tightened the `core/profiles/lifecycle.ts`, `core/dnsdist/doh.ts` and `core/dnsdist/dot.ts` file headers keeping every fact; the `core/profiles/mobileconfig.ts` header was already tight and stayed — no code reshape was needed.

**Evidence**:
- Verified: owner pre-approved implementation, commit, push and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output last session.
- Verified: `node --check` clean on the three changed files — command output this session.
- Verified: focused tests pass 61/61 — command output this session.
- Verified: `npm run check` green — 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; owner waived Finnish walkthroughs for the remaining batches — use short plain-English summaries.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 15
- [x] `npm run check` green
- [x] change review
- [x] handoff with walkthrough
- [ ] commit + push

**Blockers**: None

**Files Modified**: core/profiles/lifecycle.ts, core/dnsdist/{doh,dot}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-15-profiles-and-profile-access.md
**Git Context**: `0c5ff7c` refactor user records (head)
**Cycle**: Started 2026-12-09 20:26; Finished -; Plan rounds 0 (Complexity 3, self-check); Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 18:54] [nxd] [main] core style batch 14 — user records and lifecycle

**Objective & Rationale**: owner request — continue the 23-batch zero-behavior cleanup of `core/`; Batch 14 covers the user files `core/users/users.ts`, `core/users/lifecycle.ts`, `core/users/own-domains.ts` and `core/users/users-cdb.ts`.

**Implementation Plan Summary**:
- Plan: [core-style-batch-14-user-records-and-lifecycle.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-14-user-records-and-lifecycle.md) — owner pre-approved implementation, commit and push; `check-plan.sh` prints `plan ok`.
- Tightens the file headers in the four files, reflows one broken comment line in `own-domains.ts` and folds the duplicated `parsedQps` positive check inside `addUser` into one named value; exported names, stored rows, transactions, audit lines, quotas, the own-domain cap and merge rules, the users.cdb format, validation, errors and output stay unchanged.
- Marks Batch 14 as in progress in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Implemented the cleanup with no exported-name, store, lifecycle, validation, own-domain, cdb-format, error or output change.
- Tightened the file headers of all four `core/users/` files keeping every fact; reflowed the broken `OwnTargetSpec` comment line in `own-domains.ts`; folded the duplicated `parsedQps` positive check inside `addUser` into one `effectiveLimit` value with identical results.

**Evidence**:
- Verified: owner pre-approved implementation, commit, push and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: `node --check` clean on all four files — command output this session.
- Verified: focused tests pass 74/74 — command output this session.
- Verified: `npm run check` green — 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; every batch ends with a concise practical Finnish walkthrough keeping identifiers, paths and technical terms in English.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 14
- [x] `npm run check` green
- [x] change review
- [x] handoff with Finnish walkthrough
- [ ] commit + push

**Blockers**: None

**Files Modified**: core/users/{users,lifecycle,own-domains,users-cdb}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-14-user-records-and-lifecycle.md
**Git Context**: `2a112cf` refactor accounts and partners (head)
**Cycle**: Started 2026-12-09 18:54; Finished -; Plan rounds 0 (Complexity 3, self-check); Change rounds 1; Owner steps -/-

**Verification Status**: Not Verified
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 18:50] [nxd] [main] core style batch 13 — accounts and partners

**Objective & Rationale**: owner request — continue the 23-batch zero-behavior cleanup of `core/`; Batch 13 covers the account and partner files `core/accounts/accounts.ts`, `core/accounts/lifecycle.ts`, `core/partners/partners.ts` and `core/partners/lifecycle.ts`.

**Implementation Plan Summary**:
- Plan: [core-style-batch-13-accounts-and-partners.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-13-accounts-and-partners.md) — owner pre-approved implementation, commit and push; `check-plan.sh` prints `plan ok`.
- Tightens the file headers in the four files and flattens the one nested ternary inside `addAccount` (`contactTaken`) into `if`/`else` style; exported names, stored rows, transactions, audit lines, quotas, the contact invariant, validation, errors and output stay unchanged.
- Marks Batch 13 as in progress in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Implemented the cleanup with no exported-name, store, lifecycle, validation, quota, contact-invariant, partner-semantics, error or output change.
- Tightened the `core/accounts/accounts.ts`, `core/accounts/lifecycle.ts` and `core/partners/lifecycle.ts` file headers keeping every fact; flattened the nested ternary inside `addAccount` (`contactTaken`) into `if`/`else` with identical results. The `core/partners/partners.ts` header was already short and stayed.

**Evidence**:
- Verified: owner pre-approved implementation, commit, push and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: `node --check` clean on all four files — command output this session.
- Verified: focused tests pass 46/46 — command output this session.
- Verified: `npm run check` green — 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; every batch ends with a concise practical Finnish walkthrough keeping identifiers, paths and technical terms in English.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 13
- [x] `npm run check` green
- [x] change review
- [x] handoff with Finnish walkthrough
- [ ] commit + push

**Blockers**: None

**Files Modified**: core/accounts/{accounts,lifecycle}.ts, core/partners/lifecycle.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-13-accounts-and-partners.md
**Git Context**: `bed45ed` refactor network update jobs (head)
**Cycle**: Started 2026-12-09 18:50; Finished -; Plan rounds 0 (Complexity 3, self-check); Change rounds 1; Owner steps -/-

**Verification Status**: Not Verified
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 18:45] [nxd] [main] core style batch 12 — network update jobs

**Objective & Rationale**: owner request — continue the 23-batch zero-behavior cleanup of `core/`; Batch 12 covers the network update files `core/lists/fetch.ts`, `core/dnsdist/safesearch.ts`, `core/system/safesearch.ts` and `core/system/dyndns.ts`.

**Implementation Plan Summary**:
- Plan: [core-style-batch-12-network-update-jobs.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-12-network-update-jobs.md) — owner pre-approved implementation, commit and push; `check-plan.sh` prints `plan ok`.
- Tightens the file headers in the four files and flattens the one nested ternary inside `countListNames` into `if`/`else` style; exported names, URLs, redirects, timeouts, caps, guards, commands, SafeSearch targets, DynHost hostnames, log format, errors and output stay unchanged.
- Marks Batch 12 as in progress in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Implemented the cleanup with no exported-name, URL, redirect, timeout, cap, guard, command, SafeSearch-target, DynHost-hostname, log-format, error or output change.
- Tightened the `fetch.ts` file header and flattened the nested ternary inside `countListNames` into `if`/`else` with identical results; tightened the `dnsdist/safesearch.ts` and `system/safesearch.ts` headers; tightened the `dyndns.ts` header and normalized its lowercase helper comments keeping every fact.

**Evidence**:
- Verified: owner pre-approved implementation, commit, push and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: `node --check` clean on all four files — command output this session.
- Verified: focused tests pass 74/74 — command output this session.
- Verified: `npm run check` green — 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; every batch ends with a concise practical Finnish walkthrough keeping identifiers, paths and technical terms in English.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 12
- [x] `npm run check` green
- [x] change review
- [x] handoff with Finnish walkthrough
- [ ] commit + push

**Blockers**: None

**Files Modified**: core/lists/fetch.ts, core/dnsdist/safesearch.ts, core/system/{safesearch,dyndns}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-12-network-update-jobs.md
**Git Context**: `fd85631` refactor list rules and catalogs (head)
**Cycle**: Started 2026-12-09 18:45; Finished -; Plan rounds 0 (Complexity 3, self-check); Change rounds 1; Owner steps -/-

**Verification Status**: Not Verified
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 18:38] [nxd] [main] core style batch 11 — list rules and catalogs

**Objective & Rationale**: owner request — continue the 23-batch zero-behavior cleanup of `core/`; Batch 11 covers the list rule and catalog files `blocklist.ts`, `sources.ts`, `whitelist.ts` and `provenance.ts`.

**Implementation Plan Summary**:
- Plan: [core-style-batch-11-list-rules-and-catalogs.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-11-list-rules-and-catalogs.md) — owner pre-approved implementation, commit and push; `check-plan.sh` prints `plan ok`.
- Tightens the file headers in `blocklist.ts`, `sources.ts`, `whitelist.ts` and `provenance.ts`, and flattens the two nested ternaries inside `parseListLine` into guard-clause style; exported names, catalog content and order, parse semantics, emitted records, stats, hit order and errors stay unchanged.
- Marks Batch 11 as in progress in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Implemented the cleanup with no exported-name, catalog, ordering, parse, mask, stats, provenance, error or output change.
- Tightened the `blocklist.ts`, `sources.ts`, `whitelist.ts` file headers and the `buildListFileName` comment; flattened the two nested ternaries inside `parseListLine` into guard-clause/`if`-`else` shape with identical results; hoisted the empty-categories guard in `findListSourceHits` above the `hits` array. The `provenance.ts` header was already short and stayed.

**Evidence**:
- Verified: owner pre-approved implementation, commit, push and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: `node --check` clean on all four files — command output this session.
- Verified: focused tests pass 82/82 — command output this session.
- Verified: `npm run check` green — 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; every batch ends with a concise practical Finnish walkthrough keeping identifiers, paths and technical terms in English.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 11
- [x] `npm run check` green
- [x] change review
- [x] handoff with Finnish walkthrough
- [ ] commit + push

**Blockers**: None

**Files Modified**: core/lists/{blocklist,sources,whitelist,provenance}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-11-list-rules-and-catalogs.md
**Git Context**: `b8d7240` refactor cdb build and decisions (head)
**Cycle**: Started 2026-12-09 18:38; Finished -; Plan rounds 0 (Complexity 3, self-check); Change rounds 1; Owner steps -/-

**Verification Status**: Not Verified
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 18:32] [nxd] [main] core style batch 10 — cdb build and decisions

**Objective & Rationale**: owner request — continue the 23-batch zero-behavior cleanup of `core/`; Batch 10 covers the cdb build and decision files `write.ts`, `bundle.ts` and `decide.ts`.

**Implementation Plan Summary**:
- Plan: [core-style-batch-10-cdb-build-and-decisions.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-10-cdb-build-and-decisions.md) — owner pre-approved implementation, commit and push; `check-plan.sh` prints `plan ok`.
- Tightens the file headers and the stream-contract comment in `write.ts`, `bundle.ts` and `decide.ts`, converts the record-layout `entries.map` into a for-of accumulation, and computes the sorted member list once in `publishBundleLocked`; exported names, byte/key formats, bundle layout, ordering and errors stay unchanged.
- Marks Batch 10 as in progress in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Implemented the cleanup with no exported-name, byte/key-format, bundle-layout, ordering, error or output change.
- Tightened the `write.ts`, `bundle.ts` and `decide.ts` file headers and the `writeCdbImageStream` contract comment; converted the `buildCdbImage` record-layout `entries.map` into a for-of accumulation with identical record order, error points and position arithmetic; computed the sorted member list once (`memberNames`) in `publishBundleLocked` for the install loop and `manifestFiles`.

**Evidence**:
- Verified: owner pre-approved implementation, commit, push and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: `node --check` clean on all three files — command output this session.
- Verified: focused tests pass 138/138 — command output this session.
- Verified: `npm run check` green — 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; every batch ends with a concise practical Finnish walkthrough keeping identifiers, paths and technical terms in English.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 10
- [x] `npm run check` green
- [x] change review
- [x] handoff with Finnish walkthrough
- [ ] commit + push

**Blockers**: None

**Files Modified**: core/cdb/{write,bundle,decide}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-10-cdb-build-and-decisions.md
**Git Context**: `6426722` refactor cdb format files (head)
**Cycle**: Started 2026-12-09 18:32; Finished -; Plan rounds 0 (Complexity 3, self-check); Change rounds 1; Owner steps -/-

**Verification Status**: Not Verified
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 18:27] [nxd] [main] core style batch 9 — cdb format

**Objective & Rationale**: owner request — continue the 23-batch zero-behavior cleanup of `core/`; Batch 9 covers the cdb format files `names.ts`, `records.ts` and `read.ts`.

**Implementation Plan Summary**:
- Plan: [core-style-batch-9-cdb-format.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-9-cdb-format.md) — owner pre-approved implementation, commit and push; `check-plan.sh` prints `plan ok`.
- Tightens comments in `names.ts`, `records.ts` and `read.ts`, moves the layout comment in `records.ts` above the imports, and flattens the rule-sort comparator; exported names, byte/key formats, ordering and errors stay unchanged.
- Marks Batch 9 as in progress in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Implemented the cleanup with no exported-name, byte/key-format, ordering, error or output change.
- Tightened the `names.ts` and `read.ts` file headers, the `decodeDnsWireName` note and the `readCdbRecordCount` comment; moved the layout comment in `records.ts` above the imports; flattened the rule-sort comparator into flat if-returns with identical ordering.

**Evidence**:
- Verified: owner pre-approved implementation, commit, push and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: `node --check` clean on all three files — command output this session.
- Verified: focused tests pass 104/104 — command output this session.
- Verified: `npm run check` green — 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; every batch ends with a concise practical Finnish walkthrough keeping identifiers, paths and technical terms in English.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 9
- [x] `npm run check` green
- [x] change review
- [x] handoff with Finnish walkthrough
- [ ] commit + push

**Blockers**: None

**Files Modified**: core/cdb/{names,records,read}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-9-cdb-format.md
**Git Context**: `986c2cf` refactor store policy tables (head)
**Cycle**: Started 2026-12-09 18:27; Finished -; Plan rounds 0 (Complexity 3, self-check); Change rounds 1; Owner steps -/-

**Verification Status**: Not Verified
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 18:20] [nxd] [main] core style batch 8 — store policy tables

**Objective & Rationale**: owner request — continue the 23-batch zero-behavior cleanup of `core/`; Batch 8 covers the debug_expiries, limits and own_domains store table files.

**Implementation Plan Summary**:
- Plan: [core-style-batch-8-store-policy-tables.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-8-store-policy-tables.md) — owner pre-approved implementation, commit and push; `check-plan.sh` prints `plan ok`.
- Cleans comments and internal-only names in `tables/debug.ts`, `tables/limits.ts` and `tables/own-domains.ts`; exported names, schemas, SQL strings, row shapes, ordering and errors stay unchanged.
- Marks Batch 8 as in progress in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Implemented the cleanup with no exported-name, schema, SQL, row-shape, ordering, error or output change.
- Renamed internal-only `nowSec` → `nowEpochSec` in `deleteDebugRows`; tightened the `deleteDebugRows` comment, the `limits.ts` header and the `own-domains.ts` header.

**Evidence**:
- Verified: owner pre-approved implementation, commit, push and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: focused tests pass 137/137 — command output this session.
- Verified: `npm run check` green — typecheck, eslint, prettier, 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; every batch ends with a concise practical Finnish walkthrough keeping identifiers, paths and technical terms in English.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 8
- [x] `npm run check` green
- [x] change review
- [x] handoff with Finnish walkthrough
- [ ] commit + push

**Blockers**: None

**Files Modified**: core/store/tables/{debug,limits,own-domains}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-8-store-policy-tables.md
**Git Context**: `4fc2513` refactor store identity tables (head)
**Cycle**: Started 2026-12-09 18:20; Finished -; Plan rounds 0 (Complexity 3, self-check); Change rounds 1; Owner steps -/-

**Verification Status**: Not Verified
**Pushed**: No
**Deployed**: No

## [2026-12-09 18:12] [nxd] [main] core style batch 7 — store identity tables

**Objective & Rationale**: owner request — continue the 23-batch zero-behavior cleanup of `core/`; Batch 7 covers the accounts, users+profiles and partners store table files.

**Implementation Plan Summary**:
- Plan: [core-style-batch-7-store-identity-tables.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-7-store-identity-tables.md) — owner pre-approved implementation, commit and push; `check-plan.sh` prints `plan ok`.
- Cleans comments and internal-only names in `tables/accounts.ts`, `tables/users.ts` and `tables/partners.ts`; exported names, schemas, SQL strings, row shapes, ordering and errors stay unchanged.
- Marks Batch 7 as in progress in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Implemented the cleanup with no exported-name, schema, SQL, row-shape, ordering, error or output change.
- Renamed internal-only `stmt`/`where` in `listProfileRows`; merged the duplicated UPDATE-helper comment in `accounts.ts`; tightened the `users.ts` header and the `updateProfileCredentialField` check comment.

**Evidence**:
- Verified: owner pre-approved implementation, commit, push and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: focused tests pass 81/81 — command output this session.
- Verified: `npm run check` green — typecheck, eslint, prettier, 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; every batch ends with a concise practical Finnish walkthrough keeping identifiers, paths and technical terms in English.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 7
- [x] `npm run check` green
- [x] change review
- [x] handoff with Finnish walkthrough
- [ ] commit + push

**Blockers**: None

**Files Modified**: core/store/tables/{accounts,users}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-7-store-identity-tables.md
**Git Context**: `0928346` finalize core style batches (head)
**Cycle**: Started 2026-12-09 18:12; Finished -; Plan rounds 0 (Complexity 3, self-check); Change rounds 1; Owner steps -/-

**Verification Status**: Not Verified
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 15:52] [nxd] [main] core style batch 2 — command runtime

**Objective & Rationale**: owner request — continue the 23-batch zero-behavior cleanup of `core/`; Batch 2 covers the command runtime files.

**Implementation Plan Summary**:
- Plan: [core-style-batch-2-command-runtime.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-2-command-runtime.md) — owner approved; `check-plan.sh` prints `plan ok`.
- Cleans comments and internal-only names in `cli.ts`, `context.ts` and `config.ts`; exported behavior, paths, types and file formats stay unchanged.
- Marks Batch 2 as in progress in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Three read-only surveys mapped consumers, tests and docs; the parent read the target files, focused tests, KI sections and representative consumers.
- Implemented the cleanup with no exported-name, path, output, wire, store or deploy-format change.
- `confirm`, `confirmOrCancel`, `isMainModule`, `runMain`, `runEntry`, `caddyEnvironment` and `serverContext` keep the same contracts.

**Evidence**:
- Verified: owner approved the plan this session.
- Verified: focused runtime/deploy tests pass 78/78 — command output this session.
- Verified: `npm run check` green — typecheck, eslint, prettier, 803/803 tests — command output this session.
- Verified: change review #1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; every batch ends with a concise practical Finnish walkthrough keeping identifiers, paths and technical terms in English; do not overwrite the older unrelated work-log edits.

**Current Status / TODOs**:
- [x] survey + plan approval
- [x] implement Batch 2
- [x] `npm run check` green
- [x] change review
- [ ] handoff with Finnish walkthrough
- [ ] owner approves commit + push

**Blockers**: None

**Files Modified**: core/runtime/{cli,context,config}.ts, docs/plans/roadmap.md, docs/work-log.md, .agents/plans/core-style-batch-2-command-runtime.md, .agents/reports/verification-findings.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-2-command-runtime.md
**Git Context**: `4e59d60` start core style batch series (head)
**Cycle**: Started 2026-12-09 15:12; Finished -; Plan rounds 0 (Complexity 3, self-check); Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 15:07] [nxd] [main] core style batch 1 — runtime base

**Objective & Rationale**: owner request — start a 23-batch zero-behavior cleanup of `core/`; Batch 1 covers the four runtime base files.

**Implementation Plan Summary**:
- Plan: [core-style-batch-1-runtime-basics.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-1-runtime-basics.md) — owner approved; `check-plan.sh` prints `plan ok`.
- Removes noisy comments from `node.ts`, `errors.ts` and `bin.ts`; shortens the `signals.ts` spec and makes its signal table explicit.
- Records the 23-batch order and the Finnish-walkthrough series rule in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Batch map verified: 23 batches cover all 83 `core/**/*.ts` files exactly once.
- Implemented Batch 1 with no exported-name, path, output, wire, store or deploy-format change.
- `trapSignals` keeps the same signal set, registration order, exit codes, async cleanup handling, second-signal behavior and unhook behavior.

**Evidence**:
- Verified: owner approved the plan this session.
- Verified: focused runtime tests pass 8/8 — command output this session.
- Verified: `npm run check` green — typecheck, eslint, prettier, 803/803 tests — command output this session.
- Verified: change review #1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; every batch ends with a concise practical Finnish walkthrough keeping identifiers, paths and technical terms in English.

**Current Status / TODOs**:
- [x] survey + batch map + plan approval
- [x] implement Batch 1
- [x] `npm run check` green
- [x] change review
- [ ] handoff with Finnish walkthrough
- [ ] owner approves commit + push

**Blockers**: None

**Files Modified**: core/runtime/{bin,errors,node,signals}.ts, docs/plans/roadmap.md, docs/work-log.md, .agents/plans/core-style-batch-1-runtime-basics.md, .agents/reports/verification-findings.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-1-runtime-basics.md
**Git Context**: `cd3d9a2` fix api-ctl validation errors returning 500 (head)
**Cycle**: Started 2026-12-09 14:56; Finished -; Plan rounds 0 (Complexity 3, self-check); Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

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

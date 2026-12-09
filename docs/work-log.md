## [2026-12-09 22:11] [nxd] [main] core style batch 23 — network events and WireGuard

**Objective & Rationale**: owner request — last of the 23-batch zero-behavior cleanup of `core/`; Batch 23 covers the three files `core/system/events.ts`, `core/system/wireguard.ts` and `core/pure/wireguard.ts`.

**Implementation Plan Summary**:
- Plan: [core-style-batch-23-network-events-and-wireguard.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-23-network-events-and-wireguard.md) — owner pre-approved implementation.
- Tightens the file headers keeping every fact, and flattens the two nested-ternary picks — the WEB `color` pick in `streamLiveEvents` and the runtime `preSharedKeyState` pick in `inventoryPreSharedKeys` — into `if`/`else` on the same conditions.
- Marks Batch 23 as in progress in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Implemented the cleanup with no exported-name, emit-line, color, clip, stream-argv, poll-interval, parse-rule, state, mode, error, or output change.
- Tightened the `events.ts` and `wireguard.ts` headers keeping every fact; the `core/pure/wireguard.ts` header already fit; all useful spec comments kept; both value picks now read as `if`/`else` on the same conditions.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `node --check` clean on all three files — command output this session.
- Verified: focused tests pass 42/42 — command output this session.
- Verified: `npm run check` green — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; owner waived Finnish walkthroughs for the remaining batches — use short plain-English summaries; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 23
- [x] `npm run check` green
- [x] change review
- [x] handoff with walkthrough
- [ ] commit + push

**Blockers**: None

**Files Modified**: core/system/{events,wireguard}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-23-network-events-and-wireguard.md
**Git Context**: `74aef8c` refactor system services (head)
**Cycle**: Started 2026-12-09 22:11; Finished -; Plan rounds 0 (Complexity 3, plan review skipped); Change rounds 1; Owner steps -/-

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

## [2026-12-09 17:27] [nxd] [main] core style batch 6 — store publish path

**Objective & Rationale**: owner request — continue the 23-batch zero-behavior cleanup of `core/`; Batch 6 covers the store publish path and two table helpers.

**Implementation Plan Summary**:
- Plan: [core-style-batch-6-store-publish-path.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-6-store-publish-path.md) — owner pre-approved after plan review; `check-plan.sh` prints `plan ok`.
- Cleans comments and internal-only names in `publish.ts`, `tables/lists.ts` and `tables/safesearch.ts`; exported behavior, SQL, bundle files, audit lines, key shapes and data formats stay unchanged.

**Walkthrough Summary**:
- Implemented the cleanup with no exported-name, SQL, key-shape, publish-order, bundle, audit, file-mode or return-shape change.
- A mechanical rename briefly changed the `./db.ts` import; focused tests caught it and it was corrected before the passing runs.
- Focused publish/store/safesearch/list tests pass 84/84.
- Full `npm run check` passed: typecheck, eslint, prettier and 803/803 tests.
- Change review round 1 was clean.

**Evidence**:
- Verified: owner pre-approved implementation, commit, push and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: plan review round 2 no findings — `.agents/reports/plan-review-core-style-batch-6-store-publish-path-round2.md` this session.
- Verified: focused tests pass 84/84 — command output this session.
- Verified: `npm run check` green — typecheck, eslint, prettier, 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

- Verified: owner deploy output shows `repo: 0598721 · deployed: 6c77e0e`, then `deployed 0598721`, `baseline saved`, and `check` output `WORKS` — owner output this session.

**Execution Rules**: zero behavior change; every batch ends with a concise practical Finnish walkthrough keeping identifiers, paths and technical terms in English.

**Current Status / TODOs**:
- [x] survey + plan approval
- [x] implement Batch 6
- [x] `npm run check` green
- [x] change review
- [x] handoff with Finnish walkthrough
- [x] commit + push

**Blockers**: None

**Files Modified**: core/store/publish.ts, core/store/tables/{lists,safesearch}.ts, docs/plans/roadmap.md, docs/work-log.md, .agents/plans/core-style-batch-6-store-publish-path.md, .agents/reports/verification-findings.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-6-store-publish-path.md
**Git Context**: `0598721` refactor store publish files
**Cycle**: Started 2026-12-09 17:27; Finished 2026-12-09 18:07; Plan rounds 2; Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: Yes (0598721)
**Deployed**: Yes (0598721)
**Status**: Done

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

## [2026-12-09 14:27] [nxd] [main] legacy key cleanup — plan ready

**Objective & Rationale**: owner request — remove legacy profile functionality (the old `acct_user` underscore key style from before the account/user split; owner confirms no data needs it). Scope narrowed by owner to legacy dead-code cleanup only: the threat-hit log and `set-threats` stay fully intact.

**Implementation Plan Summary**:
- Plan: [remove-legacy-keys.md](file:///Users/markus/nxd/.agents/plans/remove-legacy-keys.md) — Medium mode, `check-plan.sh` prints `plan ok`, PLAN-REVIEW checklist self-run; awaiting owner approval.
- Removes `legacyUserKey`/`legacyProfileKey` (`core/pure/format.ts`), the slash-or-underscore `userKeyPattern` in `core/dnsdist/stats.ts` (both row deleters become slash-only), the legacy merge in `getUsage` (`core/dnsdist/usage.ts`), the legacy `.uuid` rename (`core/profiles/mobileconfig.ts`) and the underscore uuid name in `deleteProfile` cleanup (`core/profiles/lifecycle.ts`).
- Untouched: store schema, cdb record layout, `dnsdist.conf`, `set-threats`, `threatlog_off`, `/var/lib/nxd-threats`, `trimStatsAndThreatLogs` threat sweep, `isPreSplitStoreShape` guard.

**Walkthrough Summary**:
- First planned the wider removal (threat log + legacy keys, Planned/Complexity 7); full-review plan review ran 2 rounds — round 1 fixed 1 low finding (internal names in owner part), round 2 clean; that plan file was then dropped when the owner narrowed scope.
- Re-surveyed and rewrote as a Medium plan: 5 core files, 3 test files (`stats.test.ts`, `usage.test.ts`, `set-threats.test.ts`), 4 KI doc files; no manual/owner-docs hits for the legacy format.
- One scout mapped the whole removal surface; parent read every cited source file.

**Evidence**:
- Verified: `check-plan.sh` prints `plan ok` for remove-legacy-keys.md — command output this session.
- Verified: every plan claim read at source this session (format.ts, stats.ts, usage.ts, mobileconfig.ts, profiles/lifecycle.ts, the three test files, the four KI files).
- Verified: superseded plan's review round 2 `no findings` — `.agents/reports/plan-review-remove-threat-log-and-legacy-keys.md`.
- Unverified: owner approval of the Medium plan — pending; implementation starts after it.

**Execution Rules**:
- Follow the plan file; threat logging stays exactly as-is; owner docs untouched (no legacy-format mentions there).

**Current Status / TODOs**:
- [x] survey + Medium plan + check-plan + self PLAN-REVIEW
- [ ] owner approves plan
- [ ] implement 5 core files
- [ ] update 3 test files + 4 KI docs
- [ ] `npm run check` green
- [ ] change review + handoff

**Blockers**: plan approval pending

**Files Modified**: .agents/plans/remove-legacy-keys.md (new), .agents/reports/plan-review-remove-threat-log-and-legacy-keys.md, docs/work-log.md — no tracked code/docs changes
**Plan**: /Users/markus/nxd/.agents/plans/remove-legacy-keys.md
**Git Context**: `cd3d9a2` fix api-ctl validation errors returning 500 (head)
**Cycle**: Started 2026-12-09 13:34; Finished -; Plan rounds 0 (Medium, self-check; earlier wider scope had 2); Change rounds -; Owner steps -/-

**Verification Status**: N/A
**Pushed**: No
**Deployed**: Not needed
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

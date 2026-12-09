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

## [2026-12-09 00:33] [nxd] [main] msp office partner layer + none removal + nat/tls sizing

**Objective & Rationale**: implement the approved MSP reseller-hierarchy decision (`docs/plans/decisions/2026-12-08-msp-hierarchy-and-scalability.md`, option 2 plus office adjustments): a Partner level above Account, `none` profile removed, and NAT/firewall/TLS sizing for an office behind one IP.

**Implementation Plan Summary**:
- Plan: [msp-office-partner.md](file:///Users/markus/nxd/.agents/plans/msp-office-partner.md) — owner approved "y"; one commit covering code, config, tests and docs.
- Partner layer: `partners` table + nullable `accounts.partner_id` via `openStore`'s first guarded `ALTER TABLE` migration; contact email unique per partner scope; commands `add-partner`/`del-partner`/`set-partner`/`show-partners`; `add-account` takes `[partner]`.
- `none` removed: `add-user` creates only `default`, `none` is a reserved profile name; existing `none` profiles are deleted by the owner after a fresh backup.
- Office sizing: dnsdist per-IP 300 qps, ufw connlimit 500 + hashlimit 300/min burst 500 (v4+v6), Caddy `:443` curves `x25519mlkem768 x25519 secp256r1`; `backup` warns on stderr when the `data.sqlite` snapshot fails.

**Walkthrough Summary**:
- Store migration, partner core/commands, partner-scoped contact rule, `none` removal, config changes and the backup warning implemented (~60 files incl. tests).
- Fixed 5 fixture/golden failures, then 8 lint errors; `npm run check` green — 791/791 tests.
- Docs updated: `docs/plans` (api-v1, roadmap, client-inventory), 7 KI files, 5 Finnish manual files.
- Change review round 1: 5 low findings (stale manual limits, missing backup-warning/partner notes in KI, unpinned API role names, missing partner-path command tests) — all fixed; round 2 clean.

**Evidence**:
- Verified: `npm run check` green — typecheck, eslint, prettier, 791/791 tests — command output this session.
- Verified: change review #2 no findings — `.agents/reports/verification-findings.md` this session.
- Verified: deploy `b44ca46` on mini, `check` `network OK · machine OK`, TLS probes pass for `X25519` and `X25519MLKEM768`, `rate-limit ip` reads `ip 300`, partner CRUD smoke test passed, second backup clean, `none` profile count `0` — owner output this session.

**Execution Rules**:
- Contact email unique per partner scope only; partner id `direct` reserved; `del-partner` refuses while accounts are linked; owner deletes legacy `none` profiles only after a fresh backup.

**Current Status / TODOs**:
- [x] implementation + tests + docs
- [x] change review (round 2 clean)
- [x] commit `b44ca46` and push
- [x] owner deploy verification on mini — all 13 `after push` steps passed (`none` count was `0`, cleanup loop skipped)

**Blockers**: None

**Files Modified**: 67 files under commands, core, server, tests, docs/ki, docs/manual, docs/plans, docs/work-log; see commit `b44ca46`
**Plan**: /Users/markus/nxd/.agents/plans/msp-office-partner.md
**Git Context**: `b44ca46` add msp partner level above accounts (head)
**Cycle**: Started 2026-12-08 20:27; Finished 2026-12-09 09:37; Plan rounds 4; Change rounds 2; Owner steps 13/13

**Verification Status**: Verified - No Issues
**Pushed**: Yes (`b44ca46`)
**Deployed**: Yes (`b44ca46` on mini — owner output this session)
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

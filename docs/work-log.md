## [2026-12-04 17:18] [nxd] [main] scan-entries add clears scan review mark

**Objective & Rationale**: a manually blocked domain should leave the scan-queue review list by itself — the owner already handled it; auto-blocked `candidate` scans stay in review as the safety check.

**Implementation Plan Summary**:
- Plan: [scan-entries-review-clear.md](file:///Users/markus/nxd/.agents/plans/scan-entries-review-clear.md) — approved by owner 2026-12-04 (Medium, complexity 3/10).
- `commands/checks/scan-entries.ts` calls `markScanReviewed(ctx, result.row.host)` after `scanEntryAdd`, guarded by `existsSync(scanQueueDbPath(ctx))` so `add` never creates `queue.sqlite` as a side effect.
- `scanEntryPublish` is a separate writer — auto-blocked `candidate` rows are untouched and stay in review.
- Command-list text, tests and KI/manual docs updated.

**Walkthrough Summary**:
- `commands/checks/scan-entries.ts` calls `markScanReviewed(ctx, result.row.host)` after `scanEntryAdd`, guarded by `existsSync(scanQueueDbPath(ctx))` so `add` never creates `queue.sqlite` when no scan ever ran.
- Command-list text gained `(clears the scan review mark)`; two new command tests (review mark set, no queue DB created).
- Docs: KI `05-monitoring-and-cli.md` (scan-entries + scan-review rows), KI `01-shared-core.md` (markScanReviewed callers), Finnish manual `01-manual.md`, `02-reference.md` (command row + review paragraph), `03-troubleshooting.md` (scan-review row).
- Change review round 1: 1 low finding — quick-reference manual missed the new path; fixed by adding the clause to `01-manual.md`. Round 2 clean.

**Evidence**:
- Verified: `markScanReviewed` matches only done `candidate`/`review` rows with `reviewed_ms = 0` — core/scamwatch/queue.ts:620-634 this session.
- Verified: `scanEntryPublish` does not go through `scanEntryAdd` — core/lists/entries.ts:79-115 vs 182+ this session.
- Verified: `check` guards `scanQueueStatus` with `existsSync` so an absent queue DB shows `unknown` — core/checks/check.ts:530 this session; the add path gets the same guard.
- Verified: `npm run check` — 902 tests pass, tsc/eslint/prettier clean — this session.
- Verified: change review round 2 no findings — verifier report this session.
- Verified: owner deploy on mini — `deployed 89f1a5f`; `check` shows `Review · none`, all sections OK — owner-pasted output this session.

**Execution Rules**:
- None beyond repo conventions.

**Current Status / TODOs**:
- [x] plan approved
- [x] implement command change + tests + docs
- [x] local checks + change review (2 rounds, clean)
- [x] owner commit approval, push, deploy — `89f1a5f` pushed and deployed

**Blockers**: None

**Files Modified**: commands/checks/scan-entries.ts, core/system/command-list.ts, tests/commands/checks/scan-entries.test.ts, tests/core/system/command-list.test.ts, docs/ki/server/05-monitoring-and-cli.md, docs/ki/core/01-shared-core.md, docs/manual/01-manual.md, docs/manual/02-reference.md, docs/manual/03-troubleshooting.md
**Plan**: .agents/plans/scan-entries-review-clear.md
**Git Context**: `89f1a5f` scan-entries add clears the scan review mark (head, pushed; `origin/main` == HEAD)
**Cycle**: Started 2026-12-04 17:18; Finished 2026-12-04 18:49; Plan rounds -; Change rounds 2; Owner steps 1/1

**Verification Status**: Verified - No Issues
**Pushed**: Yes (`89f1a5f`)
**Deployed**: Yes (`89f1a5f` — owner-pasted `deployed 89f1a5f`)
**Status**: Done

## [2026-12-04 19:14] [nxd] [main] post-quantum age backups (roadmap 12 stage 2, implemented — owner steps pending)

**Objective & Rationale**: roadmap item 12 stage 2 — migrate backups to post-quantum `age` (`age1pq1…` recipients); Debian trixie's packaged `age` 1.2.1 has no PQ support, so the plan installs upstream `age` v1.3.2 by hand.

**Implementation Plan Summary**:
- Plan: [age-pq-backups.md](file:///Users/markus/nxd/.agents/plans/age-pq-backups.md) — approved by owner 2026-12-04 (Planned, complexity 7/10, 2 review rounds clean); implemented in this session per owner.
- `server/backup-recipient.txt` → new `age1pq1…` recipient; `bin.age` → `/usr/local/bin/age`; KI + Finnish manual docs in the same commit.
- Old `age1…` backups stay classically protected; both private keys kept.

**Walkthrough Summary**:
- Agent ran the keygen step on the Mac (`age-keygen -pq` → `~/age-pq-identity.txt`, mode 0600); encrypt/decrypt round-trip printed `test`; the public key went straight into `server/backup-recipient.txt` via `age-keygen -y` — plan deviation noted in the plan file.
- `core/runtime/bin.ts` `bin.age` → `/usr/local/bin/age`; sole call site `core/system/backups.ts:250` re-verified by grep this session.
- KI docs (server/04 §3+§4, server/05 `backup` row, core/01 `bin.ts` row, conventions Repo checklist) and Finnish manuals (01, 02, 05, 06) updated per plan — two worker subagents, diffs re-read by the main agent.
- `npm run check` green: typecheck + lint + prettier + 902 tests.
- Change review round 1 (full-review): no findings — verified the recipient's Bech32/ML-KEM-768+X25519 shape, identity↔recipient key match, doc facts and the Finnish language lines.

**Evidence**:
- Verified: keygen + round-trip — `age -d -i ~/age-pq-identity.txt` printed `test` — command output this session.
- Verified: `backup-recipient.txt` is a single `age1pq1…` line with trailing newline; reviewer decoded the Bech32 and checked the key length — `.agents/reports/verification-findings.md` this session.
- Verified: `bin.age` sole call site `core/system/backups.ts:250`; `core/system/restore.ts` uses bare `age` on the Mac — grep this session + reviewer report.
- Verified: `npm run check` — 902 tests pass, tsc/eslint/prettier clean — command output this session (and again in the reviewer's temp copy).
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.
- Verified: plan approved — owner "lets implement in a new session" + resume instruction this session.
- Unverified: `/usr/local/bin/age` on mini, deploy, `sudo backup`, `restore-test` — owner steps after commit.

**Execution Rules**:
- Private identity never on mini or in git; the owner runs all server steps; no secrets in output or commits.

**Current Status / TODOs**:
- [x] plan written, reviewed (2 rounds), approved
- [x] implement plan: keygen, recipient swap, `bin.age`, docs
- [x] `npm run check` green
- [x] change review (1 round, clean)
- [ ] owner: store `~/age-pq-identity.txt` in the password manager + second place
- [ ] owner (mini): confirm packaged `age` < 1.3.0, install upstream v1.3.2 → `/usr/local/bin/age`
- [ ] commit on owner approval, push, deploy
- [ ] owner after push: deploy + `check`, `sudo backup`, Mac `restore-test` on the new archive

**Blockers**: None

**Files Modified**: core/runtime/bin.ts, server/backup-recipient.txt, docs/ki/conventions.md, docs/ki/core/01-shared-core.md, docs/ki/server/04-operations-and-deploy.md, docs/ki/server/05-monitoring-and-cli.md, docs/manual/01-manual.md, docs/manual/02-reference.md, docs/manual/05-recovery.md, docs/manual/06-technologies.md
**Plan**: .agents/plans/age-pq-backups.md
**Git Context**: `1760870` update work log for scan-entries review clear (head; this task's diff is uncommitted in the working tree)
**Cycle**: Started 2026-12-04 14:20; Finished -; Plan rounds 2; Change rounds 1; Owner steps 0/7

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No (pending — `server/` + `core/` are deploy paths)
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

## [2026-11-29 23:32] [nxd] [main] scan cloak probe + wider threat signals (plan approved, not started)

**Objective & Rationale**: Finnish scam pages cloak content — they show the scam only to Finnish mobile visitors and a blank/403 page to foreign datacenter IPs. The scan pipeline's only page view is the paid Devin cloud browser (foreign IP, desktop UA) and the free precheck is DNS-only, so a cloaked scam can be reported `legitimate` and silently dropped. Owner approved a plan for a local Finnish-IP probe plus wider threat signals (scareware, software pushes, generic phishing) on 2026-11-29.

**Implementation Plan Summary**:
- Plan `.agents/plans/scan-cloak-probe.md` — approved by owner 2026-11-29.
- New `core/scamwatch/probe.ts`: before each paid scan, mini fetches the homepage twice (Finnish iPhone UA + desktop UA) over `node:https` with per-hop public-IP validation and a pinned `lookup` (`agent: false`, no keep-alive); evidence + ~2000-char excerpt go into the Devin prompt, the scan artifact JSON and `probe:` lines in the review file.
- `pushes_software` added to the Devin structured output + prompt (scareware/fake warnings, install/download pushes, generic phishing); verdict rule stays conservative — it can only turn `legitimate` into `review`, never auto-block.
- Shared `core/runtime/http.ts` (`readBodyCapped` + `stripHtmlTags`) replaces the private copies in `lists/fetch.ts` and `scamwatch/discovery.ts`.

**Walkthrough Summary**:
- Verified the gap in code: `scanPrecheck` (`core/scamwatch/intake.ts`) is whitelist/blocklist/official/NXDOMAIN only — no HTTP; `scanDomainAttempt` (`core/scamwatch/scanner.ts`) sends the domain to a Devin cloud session; `evaluateScanOutput` (`core/scamwatch/verdicts.ts`) rejects `legitimate` outcomes with no review.
- Options presented: prompt-only fix, local probe on mini (chosen — mini is a Finnish home server, no paid proxy needed), paid Finnish proxy (rejected as unnecessary).
- Plan review ran 4 rounds (full-review): 8 + 6 + 1 findings fixed, final round clean. Key fixes: SSRF guard (public-IP check + pinned connect per hop), keep-alive bypass (`agent: false`), IANA-derived IP table, `scanText` sanitization of probe strings, non-2xx kept as evidence, all test fixtures/fakes listed, deterministic manual verification.
- Reports: `.agents/reports/plan-review-scan-cloak-probe{,-r2,-r3}.md` + delta files.

**Evidence**:
- Verified: plan approved — owner "approved. save progress, do not continue yet." this session.
- Verified: plan review round 4 clean — `Plan review #4: no findings`; reports in `.agents/reports/`.
- Verified: `check-plan.sh` prints `plan ok` on the current plan file — command output this session.
- Unverified: implementation not started; `isPublicIp` IANA table, probe behavior and the new verdict rule are plan text only.

**Execution Rules**:
- Follow the plan file; owner docs (manual) in Finnish per conventions.md; change review before HANDOFF.

**Current Status / TODOs**:
- [x] plan written, reviewed (4 rounds), approved by owner
- [ ] implement plan steps 1–9 (probe.ts, http.ts, scanner/verdicts/context changes, tests, docs, roadmap line)
- [ ] `npm run check` green
- [ ] change review
- [ ] owner manual verification after push (deploy → file-check accept → check → scan-domain → scan-reports)

**Blockers**: None — note: owner has an uncommitted edit in `core/scamwatch/verdicts.ts` (adds `apple`/`microsoft` to `SCAM_BRANDS`); implementation builds on it, do not revert.

**Files Modified**: none (plan + review reports live in git-ignored `.agents/`)
**Plan**: .agents/plans/scan-cloak-probe.md
**Git Context**: f1d32b4 finalize api system check route (HEAD, pushed); uncommitted owner edit in core/scamwatch/verdicts.ts
**Cycle**: Started -; Finished -; Plan rounds 4; Change rounds -; Owner steps -/-

**Verification Status**: Not Verified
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

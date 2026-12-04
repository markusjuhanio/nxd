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

**Execution Rules**:
- None beyond repo conventions.

**Current Status / TODOs**:
- [x] plan approved
- [x] implement command change + tests + docs
- [x] local checks + change review (2 rounds, clean)
- [ ] owner commit approval, push, deploy

**Blockers**: None

**Files Modified**: commands/checks/scan-entries.ts, core/system/command-list.ts, tests/commands/checks/scan-entries.test.ts, tests/core/system/command-list.test.ts, docs/ki/server/05-monitoring-and-cli.md, docs/ki/core/01-shared-core.md, docs/manual/01-manual.md, docs/manual/02-reference.md, docs/manual/03-troubleshooting.md
**Plan**: .agents/plans/scan-entries-review-clear.md
**Git Context**: `c4b11c1` update work log for phishtank discovery source (head)
**Cycle**: Started 2026-12-04 17:18; Finished -; Plan rounds -; Change rounds 2; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-04 17:03] [nxd] [main] post-quantum age backups (roadmap 12 stage 2, plan approved)

**Objective & Rationale**: roadmap item 12 stage 2 — migrate backups to post-quantum `age` (`age1pq1…` recipients); Debian trixie's packaged `age` 1.2.1 has no PQ support, so the plan installs upstream `age` v1.3.2 by hand.

**Implementation Plan Summary**:
- Plan: [age-pq-backups.md](file:///Users/markus/nxd/.agents/plans/age-pq-backups.md) — approved by owner 2026-12-04 (Planned, complexity 7/10, 2 review rounds clean); implementation continues in a new session per owner.
- Owner generates the `age-keygen -pq` identity on the Mac (only the public key enters `server/backup-recipient.txt`); upstream `age` v1.3.2 → `/usr/local/bin/age` on mini (sha256-verified; Debian `/usr/bin/age` stays as rollback); one-line `bin.age` path change; KI + Finnish manual docs in the same commit.
- Old `age1…` backups stay classically protected; both private keys kept.

**Walkthrough Summary**:
- Verified Debian trixie ships `age` 1.2.1 (no PQ); PQ support is native from upstream v1.3.0; the Mac already runs v1.3.2 with `age-keygen -pq`.
- `age-plugin-pq` rejected: the nightly backup runs under cron with a minimal PATH, and plugin lookup depends on that PATH.
- Plan review round 1: 3 low findings fixed (placeholder step dropped, v1.3.2-over-v1.4.0 rationale corrected, private-key custody step added); round 2 clean.

**Evidence**:
- Verified: Debian trixie `age` = 1.2.1-1 — packages.debian.org fetch this session.
- Verified: upstream v1.3.2 linux-amd64 tarball sha256 `cbe24006…ac10` — downloaded from the official release URL this session; independent reviewer re-verified.
- Verified: `bin.age` = `/usr/bin/age` (`core/runtime/bin.ts:4`), sole call site `core/system/backups.ts:250`; `core/system/restore.ts:455` uses bare `age` on the Mac.
- Verified: plan approved — owner "lets implement in a new session" this session.

**Execution Rules**:
- Private identity never on mini or in git; the owner runs all server steps; no secrets in output or commits.

**Current Status / TODOs**:
- [x] plan written, reviewed (2 rounds), approved
- [ ] implement plan (new session): owner keygen → recipient swap + `bin.age` + docs → `npm run check` → change review → owner steps (install age on mini, deploy, `sudo backup`, `restore-test`)

**Blockers**: None — implementation continues in a new session per owner.

**Files Modified**: none (plan + review reports live in git-ignored `.agents/`)
**Plan**: .agents/plans/age-pq-backups.md
**Git Context**: `c4b11c1` update work log for phishtank discovery source (head at planning time; HEAD moved on since)
**Cycle**: Started 2026-12-04 14:20; Finished -; Plan rounds 2; Change rounds -; Owner steps -/-

**Verification Status**: Not Verified
**Pushed**: N/A
**Deployed**: Not needed
**Status**: In progress

## [2026-12-04 15:01] [nxd] [main] phishtank discovery source

**Objective & Rationale**: add PhishTank's verified-online phishing feed as a third background discovery source; the feed already lists confirmed brand phishing (the owner's `aon-okta.com` test case is in it) and the OpenPhish community feed is unavailable (registration closed).

**Implementation Plan Summary**:
- Plan: [phishtank-source.md](file:///Users/markus/nxd/.agents/plans/phishtank-source.md) — approved by owner 2026-12-04 (Medium, complexity 4/10).
- New `phishtank` adapter in `core/scamwatch/discovery.ts` reads `online-valid.csv` (~8 MB, newest first), keeps the URL column; the existing brand filter, queue caps, budgets and worker stay unchanged.
- `scan-discover` usage string and command-list text gain the third source; tests and KI/manual docs updated to three sources.

**Walkthrough Summary**:
- Added the `phishtank` adapter to `core/scamwatch/discovery.ts`: fetches `online-valid.csv` through the shared https fetch helper (32 MB cap), takes the second CSV field per line (quote-aware regex), keeps `://` rows, dedupes, returns them as raws — the existing canonicalize/official/brand-filter/queue path is unchanged. Feed is newest-first, so the 500-raw cap keeps the freshest entries. `MAX_BYTES_CT` renamed to `MAX_BYTES_FEED` (shared by crt.sh and PhishTank).
- `scan-discover` usage string and `core/system/command-list.ts` text gained the third source; the hourly cron needs no change.
- Tests: 3 new adapter tests in `discovery.test.ts`; `scan-discover.test.ts` usage strings + CSV fake routes + per-source assertions; `command-list.test.ts` golden line.
- Docs: 2 KI files + 3 Finnish manual files updated to three sources; review round 1 added the missed `04-operations-and-deploy.md` job row and the `01-shared-core.md` module row, plus one Finnish `läpi` fix.
- Change review: round 1 — 3 low doc findings, all fixed; round 2 — no findings.

**Evidence**:
- Verified: `online-valid.json` 404s after redirect; `online-valid.json.gz` and `online-valid.csv` return 200 — curl output this session.
- Verified: feed contents — 42,188 rows, ~15,700 unique hosts, first entry is `aon-okta.com` verified 2026-12-04 — downloaded and parsed this session.
- Verified: feed is newest-first (phish_id descending at the head) — parsed this session.
- Verified: `npm run check` equivalents green — prettier, eslint, tsc --noEmit, 900/900 tests — command output this session.
- Verified: change review round 2 "no findings" — verifier agent this session; round 1's 3 findings confirmed fixed in files.
- Verified: verifier ran the real feed through `runDiscovery` in a temp copy — `raw 42186, matched 4, queued 3`, no error — verifier report this session.
- Verified: owner live run on mini — `deploy` printed `deployed 63ddf79`; `file-check accept` saved the baseline; `sudo scan-discover phishtank` printed `phishtank · ok · raw 42192 · matched 6 · queued 2 · seen 2 · flags 0 · invalid 0 · noBrand 491 · official 3` — owner-pasted output this session.

**Execution Rules**:
- None beyond repo conventions.

**Current Status / TODOs**:
- [x] plan approved
- [x] implement adapter + usage/command-list text
- [x] tests + docs
- [x] local checks
- [x] change review (2 rounds, clean)
- [x] owner commit approval, push, deploy — `63ddf79` pushed and deployed
- [x] owner live check: `sudo scan-discover phishtank` on mini after deploy — passed

**Blockers**: None

**Files Modified**: core/scamwatch/discovery.ts, commands/checks/scan-discover.ts, core/system/command-list.ts, tests/core/scamwatch/discovery.test.ts, tests/commands/checks/scan-discover.test.ts, tests/core/system/command-list.test.ts, docs/ki/core/01-shared-core.md, docs/ki/server/04-operations-and-deploy.md, docs/ki/server/05-monitoring-and-cli.md, docs/manual/01-manual.md, docs/manual/02-reference.md, docs/manual/03-troubleshooting.md, docs/work-log.md
**Plan**: .agents/plans/phishtank-source.md
**Git Context**: `63ddf79` add phishtank feed as third discovery source (head, pushed; `origin/main` == HEAD)
**Cycle**: Started 2026-12-04 15:01; Finished 2026-12-04 16:28; Plan rounds -; Change rounds 2; Owner steps 1/1

**Verification Status**: Verified - No Issues
**Pushed**: Yes (`63ddf79`)
**Deployed**: Yes (`63ddf79` — owner-pasted `deployed 63ddf79`)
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

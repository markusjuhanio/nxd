## [2026-12-04 13:40] [nxd] [main] wireguard psk rotation (implemented, awaiting commit approval)

**Objective & Rationale**: implement stage 1 of the post-quantum migration: verify existing WireGuard shared keys, rotate one test key safely, and keep a rollback path.

**Implementation Plan Summary**:
- Plan: [wireguard-psk.md](file:///Users/markus/nxd/.agents/plans/wireguard-psk.md) — approved by owner 2026-12-04 (Planned, complexity 8/10, 3 review rounds clean).
- Add one `wg-psk` command for inventory, rotation, verification and rollback; live rotation tests only peer `10.233.34.2`.

**Walkthrough Summary**:
- Live owner-approved read-only inventory showed both current peers already have unique shared keys; planning therefore changed from initial installation to verification, rotation and rollback.
- Implemented `wg-psk` (`commands/system/wg-psk.ts` + `core/system/wireguard.ts`): `inventory` reports per-peer `psk`/`copy`/handshake state without printing key material; `rotate`/`rollback` confirm `(y/n)`, run under `/etc/wireguard/.wg-psk.lock`, back the old key up under `psk-backups/` (600/700), rewrite key file + server block + canonical and transfer client configs, apply via `wg set` with the key-file path (secret never in argv), and restore everything on failure; `verify` requires a fresh post-rotation handshake. Shared `parseWgShowRows`/`WG_ACTIVE_SEC` extracted to `core/pure/wireguard.ts` for `wgPeers` and `live`.
- Docs: roadmap item 12 (8-stage PQ migration), 5 KI files, and the Finnish manual (`01`, `02`, `04`, `06`) updated.
- Change review round 1: 8 findings (3 medium) fixed — duplicate-PSK detection, PiVPN name charset, rollback-copy validation, pre-prompt peer resolution, doc/grammar fixes, file modes. Round 2: 4 findings (1 high, 1 medium) fixed — IP-shaped-name ambiguity guard, leading `_`/`@` names, plan expectation, Finnish sentence. Round 3: no findings.

**Evidence**:
- Verified: `npm run check` green — typecheck, eslint, prettier, 897/897 tests — command output this session.
- Verified: change review round 3 "no findings" — verifier agent this session; rounds 1-2 findings all confirmed fixed in code.
- Verified: both live peers have unique shared keys — owner-pasted count-only output earlier this session, no key values.
- Verified: PiVPN transfer parent is `/home/markus` — owner-pasted `install_home=/home/markus` earlier this session.
- Unverified: the new command's live rotation behavior — checked by the plan's server steps after push and deploy.

**Execution Rules**:
- Do not print or commit secret keys. Owner runs deploy and live server steps. Rotate only `10.233.34.2` in the live test.

**Current Status / TODOs**:
- [x] plan approved
- [x] implement the approved plan
- [x] local checks green
- [x] independent change review (3 rounds, clean)
- [ ] owner commit approval, push, deploy and server verification

**Blockers**: None

**Files Modified**: core/{pure/wireguard.ts, system/wireguard.ts, checks/probes.ts, system/events.ts, system/command-list.ts, runtime/context.ts}, commands/system/wg-psk.ts, server/links, 5 KI docs, roadmap, 4 Finnish manual files, 3 new test files + helpers/command-list test updates (see `git status`)
**Plan**: .agents/plans/wireguard-psk.md
**Git Context**: `e1752d8` cleanup finnish manual docs (head before this task)
**Cycle**: Started 2026-12-04 12:03; Finished -; Plan rounds 3; Change rounds 3; Owner steps 0/10

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-03 12:12] [nxd] [main] split account/user identity

**Objective & Rationale**: remove the `account_name` user id; a user is the pair `(account, name)` in commands, the store and published keys.

**Implementation Plan Summary**:
- Plan: [account-user-split.md](file:///Users/markus/nxd/.agents/plans/account-user-split.md) — approved by owner 2026-12-03 (Planned, complexity 9/10, 3 review rounds clean).
- Store migrates to `acct`/`user` columns in one transaction; flat keys become `acct/user[/profile]`; commands take two arguments.

**Walkthrough Summary**:
- Implemented the full split: store schema + one-transaction legacy migration, pair-based core users/profiles/accounts/dnsdist/cdb, two/three-argument commands, `acct/user[/profile]` published keys and tags, dnsdist.conf BINDS/tag/statkeys parsing, iOS profile ids, and all docs/tests.
- Migration validates legacy rows in JS before any drop, tolerates legacy stores missing tables, keeps stats/threat readers dual-format for the 90-day window; real bug fixed (node:sqlite enforces FK — drop profiles before users).
- Test suite converted (856 tests green); 9 KI docs + 3 Finnish manual files updated.
- Change review round 1: 10 findings (1 medium) all fixed; round 2 clean, no findings.

**Evidence**:
- Verified: `npm run check` green — typecheck, eslint, prettier, 856/856 tests — command output this session.
- Verified: migration hand-exercised by reviewer (seeded legacy store, missing-table fixtures, non-canonical rows) — report `.agents/reports/verification-findings.md`.
- Verified: change review round 2 "no findings" — reviewer 4c5a44dc this session.
- Verified: owner server verification on mini passed 4/4 — `deploy` printed `deployed e6b20ad`, `bundle-build` published users.cdb 20 keys / config.cdb 7 keys / bundle v195 with no migration error; `deploy status` in sync; `file-check accept` baseline 350; `check` WORKS, Files OK; `show-user nxd markus` prints account/user/limits/profiles, `why nxd markus default example.com` prints the `nxd/markus/default` decision, `rate-limit` lists `acct/user` keys — owner-pasted output this session.

**Execution Rules**:
- Follow the plan file; owner runs deploy/bundle-build/check on mini after push.

**Current Status / TODOs**:
- [x] plan approved
- [x] implement the 12-step plan
- [x] `npm run check` green
- [x] change review (2 rounds, clean)
- [x] owner commit approval — `e6b20ad` committed and pushed
- [x] owner server verification on mini (plan Manual Verification, 4 steps) — all passed

**Blockers**: None

**Files Modified**: 58 files — store schema/migration, core users/profiles/accounts/dnsdist/cdb, all commands, api route, dnsdist.conf, tests, 9 KI docs, 3 Finnish manual files (see `git status`)
**Plan**: .agents/plans/account-user-split.md
**Git Context**: `e6b20ad` split user id into account and name (head, pushed; `origin/main` == HEAD, clean tree)
**Cycle**: Started 2026-12-03 12:12; Finished 2026-12-03 15:22; Plan rounds 3; Change rounds 2; Owner steps 4/4

**Verification Status**: Verified - No Issues
**Pushed**: Yes (`e6b20ad`)
**Deployed**: Yes (`e6b20ad`, bundle v195)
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

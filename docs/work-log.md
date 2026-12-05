## [2026-12-05 17:49] [nxd] [main] public page mobile tabs + tighter section gaps

**Objective & Rationale**: the profile tab switcher looked broken on phone width (a wrapping pill) and the gaps between the page's sections were too large.

**Implementation Plan Summary**:
- Direct fix in `server/public/public-page.template.html`: on ≤620 px the `.tabs` control becomes a full-width segmented control with equal segments and a 16 px radius; `.sec` margin 28→14 px, `.stats` top margin 56→28 px, `footer` top margin 56→28 px.

**Walkthrough Summary**:
- Edited the template CSS, rendered a local preview (4 fake tabs) for owner review — owner approved the look ("looks good"), committed, deployed on mini and republished the page (`build-public-page` + `public-page on`); owner confirmed live.

**Evidence**:
- Verified: owner visual check of the local preview and of the live `https://nxd.fi` after `public-page on` — this session.
- Verified: deploy on mini showed `deployed f446558`.

**Execution Rules**: page styles live only in the template — `build-public-page` republishes.

**Current Status / TODOs**:
- [x] all — nothing open

**Blockers**: None

**Files Modified**: server/public/public-page.template.html, docs/work-log.md (this entry)
**Plan**: None
**Git Context**: main, commit f446558
**Cycle**: Started 2026-12-05 17:30; Finished 2026-12-05 17:49; Plan rounds -; Change rounds 1; Owner steps 2/2

**Verification Status**: Verified - No Issues
**Pushed**: Yes (f446558)
**Deployed**: Yes (f446558 — `deploy` output on mini)
**Status**: Done

## [2026-12-05 17:25] [nxd] [main] public page on nxd.fi root

**Objective & Rationale**: serve the public page on the domain root `nxd.fi` while the DNS service stays on `dns.nxd.fi`; both names keep tracking the changing home IP via DynHost. Owner already created the OVH records (root A record, TTL 60, DynHost-managed — verified live).

**Implementation Plan Summary**:
- Plan: [root-public-page.md](file:///Users/markus/nxd/.agents/plans/root-public-page.md) — approved by owner 2026-12-05 (Planned, complexity 6/10; plan review 2 rounds, 10 findings fixed).
- `ovh-dyn` updates two DynHost records (`dns.nxd.fi` + `nxd.fi`) with the ONE existing credential pair — owner curl test showed the `dns.nxd.fi` login already covers the root, so the planned `DYNHOST_LOGIN_ROOT`/`DYNHOST_PASSWORD_ROOT` keys were dropped; Caddy gets a `{$ROOT_DOMAIN}` site via new `(tls_hybrid)`/`(access_log)` snippets; page download links become absolute via a shared `mobileconfigUrl` helper; `check` warn reads the labeled two-line log.

**Walkthrough Summary**:
- Implemented per plan: `dyndns.ts` loops two targets with per-target labeled `<host> <response>` log lines, probes once per failing run; `check.ts` warn accepts labeled and legacy lines; `config.env` gained `ROOT_DOMAIN=nxd.fi`; Caddyfile gained `(tls_hybrid)`/`(access_log)` snippets, a `{$ROOT_DOMAIN}` site and dropped the public-page import from `{$DOMAIN}`; `mobileconfigUrl(domain, dlPath)` in `core/pure/doh.ts` is the single producer for the three download-URL call sites; tests updated (two-target fetch, labeled log, partial failure, check warn cases, absolute href, root-domain output).
- Owner steps on mini all passed: existing DynHost login covers `hostname=nxd.fi` (`nochg`), `ovh-dyn` exits 0 with both names nochg, the log holds two labeled lines, `build-public-page` built (page was off → `public-page on` published it), `check` has no `ovh-dyn` warn, `nxd.fi` answers `HTTP/2 200` while `dns.nxd.fi` aborts (`000`), and a profile download worked in the browser.
- Docs updated by two delegated workers + follow-up edits: KI server 01/03/04/05, conventions.md couplings, roadmap annotation, Finnish owner manual 01/02/03/06 (incl. the outdated "DynHost can only update subdomains" claim and the dropped second credential pair).
- Change review 4 rounds: r1 5 low docs findings fixed, r2 clean; post-owner-test simplification r3 2 low (comment history, unrelated archive entry — kept as housekeeping), r4 clean.

**Evidence**:
- Verified: `npm run check` — tsc, eslint, prettier, 904 tests pass — this session (re-run after the credential simplification).
- Verified: `nxd.fi` A record live with TTL 60 → DynHost-managed (dig this session).
- Verified: `nxd.fi` serves the page (`HTTP/2 200`, loopback curl on mini), `dns.nxd.fi` aborts (`000`), download link works (browser test) — owner output this session.
- Verified: `ovh-dyn` two-target run → exit 0, `dns.nxd.fi nochg … · nxd.fi nochg …`, two labeled log lines — owner output this session.
- Verified: deployed commit → `deploy` on mini showed `deployed 043dff2`.
- Unverified: nothing left — Caddyfile syntax passed the deploy `caddy adapt` gate.

**Execution Rules**: secrets never in output; owner docs in Finnish; deploy is owner-run on mini.

**Current Status / TODOs**:
- [x] implement code + config + tests + docs per plan
- [x] owner step 1: root DynHost update works with existing login (no env change needed)
- [x] local checks + change review (4 rounds, clean)
- [x] owner: commit/push decision, deploy + verification steps 2-7 on mini

**Blockers**: None

**Files Modified**: core/{system/dyndns,status-page,checks/check,pure/doh,pure/format}.ts, commands/users/show-profile.ts, server/{config.env,caddy/Caddyfile}, tests/{helpers,core/system/dyndns,core/system/status-page,core/checks/check,commands/system/{ovh-dyn,build-public-page,public-page}}.test.ts, docs/{work-log,work-log-archive/2026-12,ki/{conventions,server/01,server/03,server/04,server/05},manual/{01,02,03,06},plans/roadmap}.md, .agents/plans/root-public-page.md
**Plan**: [root-public-page.md](file:///Users/markus/nxd/.agents/plans/root-public-page.md)
**Git Context**: main, commit 043dff2 (27 files incl. the work-log archive move)
**Cycle**: Started 2026-12-05 16:38; Finished 2026-12-05 17:39; Plan rounds 2; Change rounds 4; Owner steps 7/7

**Verification Status**: Verified - No Issues
**Pushed**: Yes (043dff2)
**Deployed**: Yes (043dff2 — `deploy` output on mini)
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

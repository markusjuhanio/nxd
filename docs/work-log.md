## [2026-11-30 12:20] [nxd] [main] readability R1 comments cleanup

**Objective & Rationale**: roadmap item 9 starts with R1: add the approved readability-style rule and remove bash/migration-history comments from `core/` and `commands/` with zero behavior change. Owner approved the R1 plan on 2026-11-30 and asked to continue later.

**Implementation Plan Summary**:
- Plan `.agents/plans/readability-r1.md` — approved by owner 2026-11-30.
- Add the approved readability-style rule to `docs/ki/conventions.md`; delete dead provenance comments and rewrite behavior-bearing parity comments as plain current specifications.
- Inventory covers 72 files in `core/` and 43 files in `commands/`; tests, code, imports, output and formatting stay unchanged.
- Update `docs/plans/roadmap.md` item 9 and run the marker scan, whitespace check and `npm run check`.

**Walkthrough Summary**:
- Added the approved readability-style rule under the TypeScript rules in `docs/ki/conventions.md`.
- Cleaned comments across the 115-file `core/`/`commands/` inventory in domain batches; migration and bash-parity notes became plain current specs, while real current names stayed.
- Recorded R1 as done in `docs/plans/roadmap.md` item 9 with the proposed commit subject.
- Change review round 1 found two low comment-accuracy issues; both were fixed and round 2 reported no findings.

**Evidence**:
- Verified: `npm run check` green — typecheck, ESLint, Prettier and 806 tests passed, 0 failed — command output this session.
- Verified: history-marker scan prints `no migration-history comment markers`; `git diff --check` exits 0; comment-only AST comparison covers all 115 target files — command outputs this session.
- Verified: change review round 2 clean — `Change review #2: no findings`; report `.agents/reports/verification-findings.md` read this session.
- Verified: `docs/ki/conventions.md` readability rule matches the approved plan text and `docs/plans/roadmap.md` item 9 has the R1 done entry — file reads/diffs this session.
- Verified: commit `caacf56` pushed to `origin/main` — `git push` output this session.
- Verified: owner deploy confirm — `deploy status` shows `repo: caacf56 · deployed: caacf56`; `file-check accept` saved 343 entries and `check` printed WORKS — owner output this session.
- Unverified: none.

**Execution Rules**:
- Follow the plan file; zero behavior change; do not edit tests, code, imports, command output or formatting outside comment text.
- `api/` is out of scope; keep real current-subject names such as `crt.sh` and `.bash_history` when they are not history narration.

**Current Status / TODOs**:
- [x] plan written, reviewed (3 rounds), approved by owner
- [x] implement plan steps 1–9 (style rule, comment cleanup, roadmap line)
- [x] marker scan, whitespace check and `npm run check` green
- [x] change review (2 rounds, round 2 clean)
- [x] owner commit approval and push — commit `caacf56` pushed
- [x] owner deploy confirm — `deploy status`: repo = deployed `caacf56`; `file-check accept` + `check` WORKS — owner output this session

**Blockers**: None

**Files Modified**: 115 files under `core/` and `commands/` (comment-only), `docs/ki/conventions.md`, `docs/plans/roadmap.md`, `docs/work-log.md`, `docs/work-log-archive/2026-11.md`
**Plan**: .agents/plans/readability-r1.md
**Git Context**: caacf56 clean readability comments across core and commands (HEAD, pushed); ace9bd2 type apiCtl return data
**Cycle**: Started 2026-11-30 01:02; Finished 2026-11-30 12:20; Plan rounds 3; Change rounds 2; Owner steps 1/1

**Verification Status**: Verified - No Issues
**Pushed**: Yes (caacf56)
**Deployed**: Yes (caacf56 — owner `deploy status`: repo = deployed, in sync; `check` WORKS)
**Status**: Done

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

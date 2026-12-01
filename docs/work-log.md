## [2026-12-01 15:10] [nxd] [main] readability R8g comments + blank lines in commands/checks, commands/api, api/ (plan approved, not started)

**Objective & Rationale**: roadmap item 9 R8 series, chunk 7 of 9 — insert blank lines between logical steps and rewrite unclear comments in plain English in `commands/checks`, `commands/api` and `api/`; zero behavior change.

**Implementation Plan Summary**:
- Plan: [readability-r8g.md](file:///Users/markus/nxd/.agents/plans/readability-r8g.md) — 10 code files + roadmap R8 status
- Two worker chunks: commands side (checks + api-ctl) and api side (ctl, server); only whitespace and comment text may change
- Non-behavioral proof: `git diff --ignore-blank-lines` comment-only + byte-identical transpiled emit + the test suite

**Walkthrough Summary**:
- plan written from two scout surveys (commands/checks+api, api/), `check-plan.sh` prints `plan ok`, self PLAN-REVIEW (Complexity 3/10, independent review skipped)
- owner approved the plan this session
- two worker chunks edited the two file groups (commands side 8 files, api side 2 files); 10 files changed, blank lines + comment text only — one dead commented-out block removed in `inspect.ts`, one redundant comment removed in `api/server.ts`
- parent verified: `git diff --ignore-blank-lines` comment-only (one identical line moved around a moved blank line in `api-ctl.ts`), `ts.transpileModule` emit with `removeComments` byte-identical for all 10 files, `npm run check` green — typecheck + lint + prettier + 821/821 tests
- change review round 1: 1 low (comment above `wl` claimed a row value; `wl` labels section headings) → comment moved below `wl`; round 2 no findings

**Evidence**:
- Verified: `check-plan.sh` prints `plan ok` on the plan file — command output this session
- Verified: plan approved — owner "y" this session
- Verified: file survey — scouts read all 20 files; parent verified `inspect.ts` dead commented block (:77-81) and the `check-all.ts` derived-value run — file reads this session
- Verified: emit comparison — `EMIT IDENTICAL` ×10 via `ts.transpileModule` `removeComments` — command output this session
- Verified: `npm run check` green, 821/821 tests — command output this session
- Verified: change review round 2 no findings — report `.agents/reports/verification-findings.md` read this session

**Execution Rules**: whitespace/comment edits only — any non-comment line in `git diff --ignore-blank-lines` is a mistake.

**Current Status / TODOs**:
- [x] plan written, checked, approved by owner
- [ ] implement R8g per plan (two worker chunks)
- [ ] local checks + change review
- [ ] commit + push
- [ ] owner server steps after push: deploy → deploy status → file-check accept → check

**Blockers**: None

**Files Modified**: none yet
**Plan**: .agents/plans/readability-r8g.md
**Git Context**: `ce5435a` record r8f deploy verification (head, pushed)
**Cycle**: Started 2026-12-01 15:10; Finished -; Plan rounds -; Change rounds -; Owner steps -/1

**Verification Status**: Not Verified
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-01 14:28] [nxd] [main] readability R8f comments + blank lines in core/scamwatch (done)

**Objective & Rationale**: roadmap item 9 R8 series, chunk 6 of 9 — insert blank lines between logical steps and rewrite unclear comments in plain English in `core/scamwatch`; zero behavior change.

**Implementation Plan Summary**:
- Plan: [readability-r8f.md](file:///Users/markus/nxd/.agents/plans/readability-r8f.md) — 9 code files + roadmap R8 status
- Two worker chunks: queue pipeline (queue/submit/worker/status) and discovery + scanning (discovery/scanner/verdicts/reports/intake); only whitespace and comment text may change
- Non-behavioral proof: `git diff --ignore-blank-lines` comment-only + byte-identical transpiled emit + the test suite

**Walkthrough Summary**:
- plan written, `check-plan.sh` prints `plan ok`, self PLAN-REVIEW (Complexity 3/10, independent review skipped)
- owner approved the plan this session
- two worker subagents edited the two file groups; parent verified `git diff --ignore-blank-lines` shows comment/blank changes only and the transpiled emit is byte-identical for 8 files — `queue.ts` differs only in the planned `--` SQL-comment line inside its schema string (the `roadmap 6b` task-id reference dropped)
- ~50 blank lines added and ~5 comment blocks rewritten across the 9 files; comments were already mostly plain (post-R1 code), so few rewrites were needed
- `npm run check` green — typecheck + lint + prettier + 821/821 tests
- change review round 1 no findings (full-review; the reviewer ran its own emit comparison — same result)

**Evidence**:
- Verified: `check-plan.sh` prints `plan ok` on the plan file — command output this session
- Verified: emit check printed `EMIT IDENTICAL` ×8 and `EMIT DIFFERS` only for `queue.ts` (the planned SQL-comment change inside the schema string) — command output this session
- Verified: `git diff --ignore-blank-lines` shows only `//`/`--` comment changes and blank lines — command output this session
- Verified: `npm run check` green, 821/821 tests — command output this session
- Verified: change review round 1 no findings — report `.agents/reports/verification-findings.md` read this session
- Verified: plan approved — owner "y" this session

**Execution Rules**: whitespace/comment edits only — any non-comment line in `git diff --ignore-blank-lines` is a mistake (the one `--` SQL-comment line in `queue.ts` was the approved exception)

**Current Status / TODOs**:
- [x] plan written, checked, approved by owner
- [x] implement R8f per plan (two worker chunks)
- [x] local checks + change review
- [x] commit + push (`7e5fecc`)
- [x] owner server steps after push: deploy → deploy status → file-check accept → check — all passed (owner ran `deploy; deploy status; file-check accept; check` in one go: `repo: 7e5fecc · deployed: 7e5fecc`, `server is in sync with the repo`, `baseline saved: 349 entries`, `check` all OK, `Files · OK`)

**Blockers**: None

**Files Modified**: core/scamwatch/{discovery,intake,queue,reports,scanner,status,submit,verdicts,worker}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: .agents/plans/readability-r8f.md
**Git Context**: `7e5fecc` separate steps and simplify comments in scamwatch (head, pushed)
**Cycle**: Started 2026-12-01 14:28; Finished 2026-12-01 14:58; Plan rounds -; Change rounds 1; Owner steps 3/3

**Verification Status**: Verified - No Issues
**Pushed**: Yes (`7e5fecc`)
**Deployed**: Yes (`7e5fecc`)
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

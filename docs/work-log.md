## [2026-12-01 13:48] [nxd] [main] readability R8e comments + blank lines in core/checks + core/system (plan approved, not started)

**Objective & Rationale**: roadmap item 9 R8 series, chunk 5 of 9 — insert blank lines between logical steps and rewrite unclear comments in plain English in `core/checks` and `core/system`; zero behavior change.

**Implementation Plan Summary**:
- Plan: [readability-r8e.md](file:///Users/markus/nxd/.agents/plans/readability-r8e.md) — 23 code files + roadmap R8 status
- Two worker chunks, one per directory; only whitespace and comment text may change
- Non-behavioral proof: `git diff --ignore-blank-lines` comment-only + byte-identical transpiled emit (hash of whitespace-stripped `transpileModule` output) + the test suite

**Walkthrough Summary**:
- plan written, `check-plan.sh` prints `plan ok`, self PLAN-REVIEW (Complexity 3/10, independent review skipped)
- owner approved the plan this session
- two worker subagents edited one directory each; parent verified `git diff --ignore-blank-lines` shows comment/blank changes only (zero non-comment changed lines) and the transpiled emit is byte-identical for all 23 files
- checks worker added ~75 blank lines and rewrote ~45 comment blocks (re-wrapped mid-phrase line breaks, plain words); system worker added ~35 blank lines and rewrote ~20 comment blocks (dropped bash-origin narration, e.g. backups header, dyndns, events)
- `npm run check` green — typecheck + lint + prettier + 821/821 tests
- change review round 1 no findings (full-review; reviewer also ran an independent AST comparison of all 23 files — 0 mismatches)

**Evidence**:
- Verified: `check-plan.sh` prints `plan ok` on the plan file — command output this session
- Verified: emit check printed all 23 hashes identical (`EMIT IDENTICAL`) — command output this session
- Verified: `git diff --ignore-blank-lines` non-comment changed-line count is 0 — command output this session
- Verified: `npm run check` green, 821/821 tests — command output this session
- Verified: change review round 1 no findings — report `.agents/reports/verification-findings.md` read this session
- Verified: plan approved — owner "y" this session

**Execution Rules**: whitespace/comment edits only — any non-comment line in `git diff --ignore-blank-lines` is a mistake

**Current Status / TODOs**:
- [x] plan written, checked, approved by owner
- [x] implement R8e per plan (two worker chunks)
- [x] local checks + change review
- [ ] commit + push
- [ ] owner server steps after push: deploy → deploy status → file-check accept → check

**Blockers**: None

**Files Modified**: core/checks/{check,details,domain,files,iptag,lists,machine,ports,probes,profile,since,status}.ts, core/system/{backups,caddy,command-list,dyndns,events,jobs,restore,safesearch,status-page,status-stats,updates}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: .agents/plans/readability-r8e.md
**Git Context**: `d200f94` record r8d deploy verification (head); R8e diff uncommitted on top
**Cycle**: Started 2026-12-01 13:48; Finished -; Plan rounds -; Change rounds 1; Owner steps 0/4

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-01 13:44] [nxd] [main] readability R8d comments + blank lines in core/lists + core/dnsdist (done)

**Objective & Rationale**: roadmap item 9 R8 series, chunk 4 of 9 — insert blank lines between logical steps and rewrite unclear comments in plain English in `core/lists` and `core/dnsdist`; zero behavior change.

**Implementation Plan Summary**:
- Plan: [readability-r8d.md](file:///Users/markus/nxd/.agents/plans/readability-r8d.md) — 16 code files + roadmap R8 status
- Two worker chunks, one per directory; only whitespace and comment text may change
- Non-behavioral proof: `git diff --ignore-blank-lines` comment-only + byte-identical transpiled emit + the test suite

**Walkthrough Summary**:
- plan written, `check-plan.sh` prints `plan ok`, self PLAN-REVIEW (Complexity 3/10, independent review skipped) found no issues
- owner approved the plan this session
- two worker subagents edited one directory each; the parent verified `git diff --ignore-blank-lines` shows comment changes only (zero non-comment changed lines) and the transpiled emit is byte-identical for all 16 files
- lists worker added blank lines across the fetcher/generator/entries functions and rewrote the dense file-header and function specs; dnsdist worker did the same across all ten files (~25 blank lines in stats.ts alone)
- `npm run check` green — typecheck + lint + prettier + 821/821 tests
- change review round 1 no findings (full-review, 3 scouts)
- owner committed `aafacc1` + `cfdc42d` mid-review (unrelated files); the R8d diff sits cleanly on top

**Evidence**:
- Verified: `check-plan.sh` prints `plan ok` on the plan file — command output this session
- Verified: emit check printed `16 files checked`, exit 0 — command output this session
- Verified: `git diff --ignore-blank-lines` non-comment changed-line count is 0 — command output this session
- Verified: `npm run check` green, 821/821 tests — command output this session
- Verified: change review round 1 no findings — report `.agents/reports/verification-findings.md` read this session
- Verified: plan approved — owner "y" this session

**Execution Rules**: whitespace/comment edits only — any non-comment line in `git diff --ignore-blank-lines` is a mistake

**Current Status / TODOs**:
- [x] plan written, checked, approved by owner
- [x] implement R8d per plan (two worker chunks)
- [x] local checks + change review
- [x] commit + push (`f5c02ea`)
- [x] owner server steps after push: deploy → deploy status → file-check → file-check accept → check — all passed (owner ran `deploy; file-check accept; check` in one go: `deployed f5c02ea`, `baseline saved: 349 entries`, `check` all OK, `Files · OK`)

**Blockers**: None

**Files Modified**: core/lists/{blocklist,entries,fetch,host,sources,whitelist}.ts, core/dnsdist/{certs,debug,dnsdist,doh,dot,limits,ratelimit,safesearch,stats,usage}.ts, docs/plans/roadmap.md, docs/work-log-archive/2026-12.md, docs/work-log.md
**Plan**: .agents/plans/readability-r8d.md
**Git Context**: `f5c02ea` separate steps and simplify comments in lists and dnsdist (head, pushed)
**Cycle**: Started 2026-12-01 12:50; Finished 2026-12-01 13:44; Plan rounds -; Change rounds 1; Owner steps 5/5

**Verification Status**: Verified - No Issues
**Pushed**: Yes (`f5c02ea`)
**Deployed**: Yes (`f5c02ea`)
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

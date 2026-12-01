## [2026-12-01 07:13] [nxd] [main] readability R8a blank lines + plain-English comments in core/pure + core/runtime (plan approved, not started)

**Objective & Rationale**: roadmap item 9 R8 series, chunk 1 of 9 — insert blank lines between logical steps and rewrite insider-shorthand comments in plain English in the foundation modules; zero behavior change. Owner approved combined blank-line + comment pass in ~8 large chunks (2026-12-01).

**Implementation Plan Summary**:
- Plan: [readability-r8a.md](file:///Users/markus/nxd/.agents/plans/readability-r8a.md) — 14 code files + conventions.md rule sharpening + roadmap R8 split record
- Non-behavioral proof: `git diff --ignore-blank-lines` may show comment changes only; 821 tests pin behavior

**Walkthrough Summary**:
- three worker subagents did the blank-line + comment pass on `core/pure/` (2 files changed) and `core/runtime/` (7 files changed); 5 tiny files needed nothing (already one-step functions or plain comments)
- ~37 blank lines inserted between logical steps; 7 insider-shorthand comments rewritten in plain English (`ephemeral`/`escape hatch`/`sneak past` jargon in exec.ts, compressed specs in cli.ts/validate.ts/signals.ts); no comments deleted
- conventions.md readability rule sharpened: comments explain why in plain simple English, never repeat the next line; roadmap records the R8a–R8i split

**Evidence**:
- Verified: `npm run check` green (821/821 tests, typecheck, lint, format) — this session
- Verified: `git diff --ignore-blank-lines` shows comment lines only — this session
- Verified: change review round 1, no findings (full-review subagent) — this session
- Verified: 821/821 tests green on clean tree — `node --test tests/` this session
- Verified: `server/` already blank-line conformant; api/ctl.ts comment is the owner's model style — scout surveys

**Execution Rules**: whitespace/comment edits only — any non-comment line in `git diff --ignore-blank-lines` is a mistake

**Current Status / TODOs**:
- [x] implement R8a per plan
- [x] local checks + change review
- [ ] commit + push
- [ ] owner server steps after push: deploy → file-check accept → check

**Blockers**: None

**Files Modified**: core/pure/{format,validate}.ts, core/runtime/{cli,config,exec,exec-pipe,exec-stream,fsx,signals}.ts, docs/ki/conventions.md, docs/plans/roadmap.md, docs/work-log.md
**Plan**: `.agents/plans/readability-r8a.md`
**Git Context**: head `d324e82` (R7 deploy verification recorded)
**Cycle**: Started 2026-12-01 07:13; Finished -; Plan rounds -; Change rounds -; Owner steps 0/3

**Verification Status**: Verified - No Issues
**Pushed**: Yes (d324e82)
**Deployed**: Not needed
**Status**: In progress

## [2026-12-01 00:01] [nxd] [main] readability R7 small-file merges (plan approved, not started)

**Objective & Rationale**: roadmap item 9 R7 — fold trivially mergeable small files into their natural homes. Survey of all non-command `.ts` files ≤50 lines + importer grep found three single-caller merges; every other small file is a shared leaf or already home (series plan predicted "a few moves or dropped").

**Implementation Plan Summary**:
- Plan `.agents/plans/readability-r7.md` — approved by owner 2026-12-01; Complexity 3, plan review skipped.
- `core/runtime/elevate.ts` → `cli.ts` (only caller `runEntry`); `core/store/audit.ts` → `publish.ts` (only caller `writeStore`); `core/profiles/profiles.ts` → `core/users/users.ts` (store readers home).
- Tests move with the code (audit→publish.test, profiles→users.test); KI docs naming the deleted paths updated. Kept: doh.ts, checks/status.ts, node.ts, errors.ts, host.ts, whitelist.ts, certs.ts — shared leaves.

**Walkthrough Summary**:
- Surveyed file sizes (`wc -l` on core/commands/server) and symbol-level importer greps for all candidates ≤50 lines; verified each merge target has exactly one caller.
- Verified `core/users/users.ts` header scope ("users/profiles readers") fits `getProfile`; verified `format.ts` scope is formatting only → `doh.ts` stays.

**Evidence**:
- Verified: single-caller claims — symbol greps this session: `elevate` only `cli.ts:184`; `appendDataAudit` only `publish.ts:277` + audit.test; `getProfile` only `show-profile.ts` + profiles.test.
- Verified: plan approved — owner "y" this session.
- Unverified: live behavior on mini — owner runs the plan's Manual Verification after push.

**Execution Rules**:
- Follow the plan file; pure code motion, no behavior change; owner docs untouched (internal refactor).

**Current Status / TODOs**:
- [x] implement plan steps 1–7 (three merges, test moves, doc path updates)
- [x] `npm run check` green (821/821)
- [x] change review — round 1 no findings (.agents/reports/verification-findings.md)
- [x] owner manual verification after push (deploy → deploy status → file-check accept → check) — owner ran on mini 2026-12-01: deployed a8a6c9b (deploy removed the 3 deleted files), in sync, WORKS, Files OK

**Blockers**: None

**Files Modified**: core/runtime/{cli,elevate}.ts, core/store/{publish,audit}.ts, core/users/users.ts, core/profiles/profiles.ts, commands/users/show-profile.ts, tests/core/store/{publish,audit}.test.ts, tests/core/users/users.test.ts, tests/core/profiles/profiles.test.ts, docs/ki/{conventions,core/01-shared-core,server/06-conventions}.md, docs/work-log.md
**Plan**: .agents/plans/readability-r7.md
**Git Context**: a8a6c9b merge single-use helpers into their callers (head, pushed)
**Cycle**: Started 2026-12-01 00:01; Finished 2026-12-01 00:22; Plan rounds 0 (skipped — Complexity 1-3); Change rounds 1; Owner steps 1/1

**Verification Status**: Verified - No Issues
**Pushed**: Yes (a8a6c9b)
**Deployed**: Yes (a8a6c9b) — owner ran deploy + deploy status + file-check accept + check on mini 2026-12-01; WORKS, Files OK, repo/deployed hashes match, deploy removed the three deleted files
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

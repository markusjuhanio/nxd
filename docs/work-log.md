## [2026-11-30 13:57] [nxd] [main] readability R2 shared output/confirm helpers

**Objective & Rationale**: roadmap item 9 continues with R2: the check/scan/delete commands' duplicated printing pieces — the `label · value` row (7 copies), the yes/no confirm tail (5 copies) and the empty→dash formatters — move into shared helpers in `core/pure/format.ts` / `core/runtime/cli.ts`. Output stays byte-identical; series rule: no behavior change.

**Implementation Plan Summary**:
- Plan `.agents/plans/readability-r2.md` — approved by owner 2026-11-30.
- New helpers: `numOrDash`/`strOrDash`/`joinOrDash` in `core/pure/format.ts`; `rowWriter(io, width)` + `confirmOrCancel(io, prompt)` in `core/runtime/cli.ts`.
- `?? '-'` sites keep `??` semantics (empty string passes through); only `|| '-'`/`=== '' ? '-'` sites use `strOrDash`; `server/deploy.ts` keeps `confirmPartial` (different read rule, cancel exits 0).
- Byte-exactness: padding-tolerant regexes in `check-all.test.ts`/`check-details.test.ts` get exact-space row assertions; a Caddy-log fixture makes the width-6 `Status` row printable.

**Walkthrough Summary**:
- Surveyed all duplication sites with file:line evidence; wrote the plan from `.agents/plans/readability-series.md` task R2.
- Plan review ran 3 rounds (full-review): round 1 found 4 (byte-pin claim overstated for check/check-details, owner wording, missing citations, unfenced verification steps); round 2 found 3 (width-6 Status row unpinned without a Caddy fixture, inaccurate dash-scope wording, deploy step still prose); round 3 clean.
- Implemented steps 1–7: helpers added, 13 command files swapped to them, new helper tests + exact-row assertions (a test worker did the test edits), KI rows + roadmap R2 line updated.
- Change review ran 2 rounds (full-review): round 1 found 1 low (roadmap said 12 command files, real count is 13 — fixed); round 2 clean. Report `.agents/reports/verification-findings.md`.
- Deviations recorded in the plan: `check-details` `let row` carries no dead initial writer (lint); test regexes use `{N}` space counts (lint).

**Evidence**:
- Verified: `npm run check` green — typecheck + lint + prettier + 811 tests, 0 failures — command output this session (final run after lint/prettier fixes).
- Verified: change review round 2 clean — `Change review #2: no findings`; report `.agents/reports/verification-findings.md` this session.
- Verified: plan approved — owner "approved. save progress, then continue in another session." prior session.
- Verified: owner manual verification on mini — `deploy` reported `deployed 048b955`, `file-check accept` saved 343 entries, `check` printed `WORKS` with aligned rows, `scan-queue` and `details` printed aligned rows at every width — owner output this session.
- Unverified: none.

**Execution Rules**:
- Follow the plan file; output bytes unchanged — every `?? '-'` site listed stays untouched; owner docs unchanged (no visible change).

**Current Status / TODOs**:
- [x] plan written, reviewed (3 rounds), approved by owner
- [x] implement plan steps 1–7 (format.ts + cli.ts helpers, 13 command files, test assertions, KI/roadmap docs)
- [x] `npm run check` green
- [x] change review (2 rounds, clean)
- [x] commit + push
- [x] owner manual verification after push (deploy → file-check accept → check → scan-queue → details)

**Blockers**: None

**Files Modified**: core/pure/format.ts, core/runtime/cli.ts, commands/checks/{check-all,check-details,inspect,scan-domain,scan-entries,scan-queue,scan-reports,why}.ts, commands/system/build-public-page.ts, commands/users/{allow-domain,del-account,del-profile,del-user}.ts, tests/core/pure/format.test.ts, tests/core/runtime/cli.test.ts, tests/commands/checks/{check-all,check-details}.test.ts, docs/ki/core/01-shared-core.md, docs/ki/server/05-monitoring-and-cli.md, docs/plans/roadmap.md
**Plan**: .agents/plans/readability-r2.md
**Git Context**: 048b955 record readability r2 task progress (HEAD, pushed); 3c286d4 share output and confirm helpers across commands (pushed)
**Cycle**: Started 2026-11-30 12:30; Finished 2026-11-30 13:57; Plan rounds 3; Change rounds 2; Owner steps 5/5

**Verification Status**: Verified - No Issues
**Pushed**: Yes (048b955)
**Deployed**: Yes (048b955)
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

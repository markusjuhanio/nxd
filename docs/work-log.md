## [2026-11-30 15:01] [nxd] [main] readability R3 ServerContext test-hook grouping

**Objective & Rationale**: roadmap item 9 continues with R3: `ServerContext`'s 12 optional test-hook fields moved into a required `deps: ServerDeps` group so the flat object holds only real fields — a mechanical rename of ~506 `ctx.<hook>` sites across ~102 files, zero behavior change.

**Implementation Plan Summary**:
- Plan `.agents/plans/readability-r3.md` — approved by owner 2026-11-30.
- New `ServerDeps` interface in `core/runtime/context.ts` holds the 12 hooks (same names, types, optionality); `ServerContext.deps` required, `serverContext` sets `deps: {}`.
- Every `ctx.<hook>` read/write became `ctx.deps.<hook>` (receivers `ctx`/`ctxN`/`t.ctx`); `npx tsc --noEmit` was the exhaustive oracle — the flat fields are gone, so any missed site is a compile error.
- Per-site `??` fallbacks stayed (defaults belong to the business modules); `exec.ts`'s `opts.runner ?? nodeRunner` sink unchanged.

**Walkthrough Summary**:
- Surveyed every hook use site with a scout inventory (~506 ctx-rooted accesses: 92 `runner:` pass-throughs, ~40 `nowMs`, fetches/sleep/probes already resolved once per function; only 2 ServerContext literal sites — `serverContext` and `makeCtx`).
- Chose grouped-optional `deps` over production-filled deps: the latter needs `runtime/` → business-module value imports and turns `nowMs` into a function.
- Plan review ran 3 rounds (full-review): round 1 found 3 (a missed `ctx.dynFetch` doc hit at 01-shared-core.md:48, owner-part identifiers, understated counts 506/92/42); round 2 found 1 (grep audit over `docs/` would hit immutable work-log archive — rescoped); round 3 clean. Report `.agents/reports/plan-review-readability-r3.md`.
- Implemented steps 1–7: `ServerDeps` added, `deps: {}` on `serverContext` + `makeCtx`, ~506-site rename across 102 files, KI rows + roadmap R3 line updated; prettier rewrapped 6 files where the rename lengthened lines.
- Change review ran 2 rounds (full-review): round 1 found 1 low (roadmap said 104 files, real count is 102 — fixed); round 2 clean. Report `.agents/reports/verification-findings.md`.
- Deviation recorded in the plan: 5 test helpers with minimal structural ctx types (`ctx: { devinFetch?: … }`) needed `{ deps: { devinFetch?: … } }` inside the declared type — scan-{domain,queue,worker}.test.ts and queue.test.ts (two helpers).

**Evidence**:
- Verified: `npm run check` green — typecheck + lint + prettier + 811 tests, 0 failures — command output this session.
- Verified: audit grep finds zero bare `ctx.<hook>` outside `ctx.deps` — command output this session.
- Verified: change review round 2 clean — `Change review #2: no findings`; report `.agents/reports/verification-findings.md` this session.
- Verified: plan approved — owner "y" this session.
- Verified: owner manual verification on mini — `deploy` reported `deployed 1004f7a`, `file-check accept` saved 343 entries, `check` printed `WORKS` — owner output this session.
- Unverified: none.

**Execution Rules**:
- Follow the plan file; behavior identical — tests keep passing unchanged in meaning; do NOT rename the non-ctx collisions listed in plan step 4.

**Current Status / TODOs**:
- [x] plan written, reviewed (3 rounds), approved by owner
- [x] implement plan steps 1–7 (context.ts `ServerDeps`, helpers.ts, ~102-file rename, tsc oracle, doc updates, roadmap R3 line)
- [x] `npm run check` green
- [x] change review (2 rounds, clean)
- [x] commit + push
- [x] owner manual verification after push (deploy → file-check accept → check)

**Blockers**: None

**Files Modified**: core/runtime/context.ts, tests/helpers.ts, ~100 renamed files across core/, commands/, server/, tests/ (full list in commit 1004f7a), docs/ki/core/01-shared-core.md, docs/ki/server/{02-profiles-and-filtering,06-conventions}.md, docs/plans/roadmap.md
**Plan**: .agents/plans/readability-r3.md
**Git Context**: 1004f7a group server context test hooks under ctx.deps (HEAD, pushed)
**Cycle**: Started 2026-11-30 14:32; Finished 2026-11-30 15:01; Plan rounds 3; Change rounds 2; Owner steps 3/3

**Verification Status**: Verified - No Issues
**Pushed**: Yes (1004f7a)
**Deployed**: Yes (1004f7a)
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

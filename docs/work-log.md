## [2026-11-30 21:13] [nxd] [main] readability R6 giant-file splits

**Objective & Rationale**: roadmap item 9 continues with R6: split the four giant files (`queue.ts` 1240, `db.ts` 1031, `deploy.ts` 953, `exec.ts` 772 lines) into smaller concern-based modules — readability, no behavior change.

**Implementation Plan Summary**:
- Plan `.agents/plans/readability-r6.md` — approved by owner 2026-11-30; one design plan, four sub-tasks each its own session/commit: R6a exec→`exec-pipe`/`exec-stream`, R6b queue→store+`submit`/`worker`/`status`, R6c db→engine+`entities`/`catalog`, R6d deploy→`deploy-scan`/`deploy-apply` + named phase functions (owner-approved refactor).
- exec/queue/db are pure moves; `db.ts` keeps all row types so type-only imports stay; ~65 import-line updates total.
- deploy: two new `server/manifest` rows before the `deploy.ts` row so a partial copy never strands the deployed engine.

**Walkthrough Summary**:
- Three scout surveys mapped every top-level declaration and internal call graph — clean one-way dependency per file verified by the plan review.
- Plan review: 3 rounds (full-review) — round 1 found 7 (verification never exercised the deployed split copy — reordered deploy→status; wrong importer counts; internal names in owner part; missing `file-check accept` step; wrong KI path; wrong replaceStoreRows reason), round 2 found 1 (stale step reference), round 3 clean. Report `.agents/reports/plan-review-readability-r6.md`.
- R6c: `db.ts` 1031 → engine `db.ts` (363 lines: schema + all row types + `openStore`/`withStore`/`readStore`/`snapshotStore`/`txt`/`num`) + `entities.ts` (477: accounts/users/profiles/limits/debug_expiries/own_domains helpers + `replaceStoreRows`/`loadStoreRows`) + `catalog.ts` (230: lists/safesearch/scan_entries helpers); ~50 importer files repointed, type-only imports unchanged (all types stayed in `db.ts`).
- R6d: `deploy.ts` 953 → orchestrator `deploy.ts` (168: mode parse, pid lock, chdir, phase calls) + `deploy-scan.ts` (543: manifest/links parse+validate, change scan, read-side phases) + `deploy-apply.ts` (467: preflight, snapshot, pending record, copy loop, linter gate, post-actions, links, record); two `server/manifest` rows before the `deploy.ts` row; phase functions take explicit params, `number | null`/`number | data` returns (number = exit code); KI + Finnish manual updated.

**Evidence**:
- Verified: plan approved by owner — "y" in chat this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: file line counts 1240/1031/953/772 — `wc -l` this session; internal call graphs — scout surveys + spot-check reads this session.
- Verified: R6c `npm run check` green (typecheck + lint + format + 821/821 tests) — command output this session.
- Verified: R6c change review #1 no findings — `.agents/reports/verification-findings.md`.
- Verified: R6d `npm run check` green (typecheck + lint + format + 821/821 tests) — command output this session.
- Verified: R6d change review round 2 no findings (round 1: 1 low — unnatural Finnish "orkesteri" in manual, fixed) — `.agents/reports/verification-findings.md`.

**Execution Rules**:
- One sub-task per session, order R6a→R6b→R6c→R6d; pure moves except deploy phase extraction; `npm run check` green per sub-task; owner deploy steps after each push.

**Current Status / TODOs**:
- [x] R6a exec.ts split (pure moves) — pushed 06ab3f9; deployed + verified on mini
- [x] R6b queue.ts split (pure moves) — pushed f89c9d3; deployed + verified on mini
- [x] R6c db.ts split (pure moves) — pushed 932eee2; deployed + verified on mini
- [ ] R6d deploy.ts split (moves + phase extraction) — implemented + change review clean; commit/push + owner deploy steps pending

**Blockers**: None

**Files Modified**: R6a committed (06ab3f9): core/runtime/{exec,exec-pipe,exec-stream}.ts + 4 importers + exec.test.ts + docs. R6b committed (f89c9d3). R6c committed (932eee2): core/store/{db,entities,catalog}.ts + 17 core importers + 33 test files + tests/helpers.ts + docs/ki/{core/01-shared-core,server/02-profiles-and-filtering,server/05-monitoring-and-cli}.md, docs/work-log.md. R6d uncommitted (this session): server/{deploy,deploy-scan,deploy-apply}.ts + server/manifest + docs/ki/{conventions,core/01-shared-core,server/04-operations-and-deploy,server/06-conventions}.md + docs/manual/02-reference.md
**Plan**: .agents/plans/readability-r6.md
**Git Context**: ed3f25b add amazon-adsystem to nxd-ads list (head, pushed; owner commits on top of f3790e5); R6d changes uncommitted
**Cycle**: Started 2026-11-30 19:41; Finished -; Plan rounds 3; Change rounds 2 (R6d); Owner steps 0/3

**Verification Status**: R6a: npm run check green + change review no findings + owner deploy verified. R6b: npm run check green (821/821) + change review no findings (.agents/reports/verification-findings.md — all 60 moved blocks byte-identical). R6c: npm run check green (821/821) + change review #1 no findings + owner deploy verified. R6d: npm run check green (821/821) + change review round 2 no findings (.agents/reports/verification-findings.md — all 15 moved helpers byte-identical, phase diffs wrapper-only)
**Pushed**: No (R6d commit pending; HEAD ed3f25b is on origin)
**Deployed**: Yes (932eee2) — owner ran deploy + file-check accept + check on mini 2026-11-30; WORKS, Files OK
**Status**: In progress — R6a+R6b+R6c done + verified; R6d implemented + reviewed, commit/push/deploy pending

## [2026-11-30 18:28] [nxd] [main] readability R5 per-quirk behavior review (plan approved, not started)

**Objective & Rationale**: roadmap item 9 continues with R5: every runtime quirk/edge behavior kept from the bash scripts is documented as a plain spec; default is keep-behavior-fix-docs, behavior changes only where the owner approves item by item.

**Implementation Plan Summary**:
- Plan `.agents/plans/readability-r5.md` — approved by owner 2026-11-30.
- ~55-row quirk decision table is the review artifact; KEEP rows get missing one-line spec comments (backups umount, del-account message, validUserId, usage raw-arg label, parseEnvFile rules, dyndns empty gateway).
- Two mechanical merges with identical behavior: `bashTestInt` → `parseInt64`; `confirmPartial` folded into `confirm` via `{ eofPartial: true }` (deploy caller only).
- KI docs updated to match; `npm run check` must stay green.

**Walkthrough Summary**:
- Scout inventory: 73 quirk/edge items across core/, commands/, tests/; ~50 deliberate oddities.
- Plan review: 3 rounds (full-review) — round 1 found 5 (quirk table missed 4 rows incl. add-user head-cut and probes digOut; missing echo-$? step; missing file entries; overstated deploy stdout claim; two comment-ok mismatches), round 2 found 1 (parseEnvFile wording), round 3 clean. Report `.agents/reports/plan-review-readability-r5.md`.

**Evidence**:
- Verified: plan approved by owner — "y" in chat this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: `npm run check` green — typecheck + lint + prettier + 821 tests, 0 failures — command output this session.
- Verified: change review #1 clean (full-review, no findings) — `.agents/reports/verification-findings.md` this session.
- Verified: owner manual verification on mini — `deploy` accepted `y` and deployed `b024f7f`, `check` printed WORKS; `set-quota fakeacct 08 08` printed `unknown account: fakeacct` with `echo $?` → `1` — owner output this session.

**Execution Rules**:
- Default is keep the behavior, fix the docs; no behavior change without per-item owner approval.

**Current Status / TODOs**:
- [x] step 1: quirk audit — spec comments verified; 6 gaps found and filled
- [x] step 2: `bashTestInt` → `parseInt64` (8 code/test files)
- [x] step 3: `confirmPartial` merged into `confirm` `{ eofPartial }` + cli.test.ts case + del-user.test.ts comment
- [x] step 4: spec comments added (backups umount, del-account message, validUserId, usage raw-arg, parseEnvFile, dyndns empty gateway)
- [x] step 5: KI docs (01-shared-core.md cli/validate rows, 04-operations-and-deploy.md backup note)
- [x] step 6: `npm run check` green — 821 tests
- [x] change review #1 clean (full-review)
- [x] HANDOFF → commit b024f7f → push
- [x] owner manual verification after push (deploy → file-check accept → check → set-quota)

**Blockers**: None

**Files Modified**: commands/users/{rate-limit,usage}.ts, core/{accounts,profiles,users}/lifecycle.ts, core/dnsdist/limits.ts, core/pure/validate.ts, core/runtime/{cli,config}.ts, core/system/{backups,dyndns}.ts, server/deploy.ts, tests/{commands/users/del-user,commands/users/rate-limit,core/pure/validate,core/runtime/cli}.test.ts, docs/ki/{core/01-shared-core,server/04-operations-and-deploy}.md, docs/plans/roadmap.md, docs/work-log.md
**Plan**: .agents/plans/readability-r5.md
**Git Context**: b024f7f document kept quirks and tidy shared helpers (pushed); owner commit 8b50fe5 on top
**Cycle**: Started 2026-11-30 18:28; Finished 2026-11-30 18:52; Plan rounds 3; Change rounds 1; Owner steps 3/3

**Verification Status**: Verified - No Issues
**Pushed**: Yes (b024f7f)
**Deployed**: Yes (b024f7f)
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

## [2026-12-01 21:10] [nxd] [main] deploy status tag names (roadmap item 11)

**Objective & Rationale**: roadmap item 11 — `deploy status` prints the tag name when HEAD sits exactly on a tag, for a readable "which version is deployed" check.

**Implementation Plan Summary**:
- Plan: [deploy-status-tag.md](file:///Users/markus/nxd/.agents/plans/deploy-status-tag.md) — approved by owner 2026-12-01.
- `printStatusHeader` gains a `git tag --points-at` lookup; `repo:`/`deployed:` get a `(tag)` suffix on tagged commits only.
- Tests extend the deploy git stub; KI + Finnish owner docs updated in the same change.

**Walkthrough Summary**:
- Implemented `tagsAt`/`tagSuffix` in `printStatusHeader` (`server/deploy-scan.ts`): `git tag --points-at` for HEAD and the deployed hash, `(tag)` suffix on tagged commits only, single lookup reused when hashes match.
- Extended the deploy git stub with a `tag` branch; three new tests cover tagged HEAD, tagged deployed-only and equal-hash reuse with multiple tags. Untagged output byte-identical (existing exact-match tests unchanged).
- `npm run check` green: typecheck, lint, format, 836 tests.
- Change review: round 1 found 1 low (broken Finnish word + missing comma in the new `02-reference.md` row) — fixed; round 2 no findings.
- Docs updated in the same change: KI server 05 deploy bullet, conventions deploy-confirm line, `02-reference.md` `deploy status` row (Finnish), roadmap item 11 marked done.

**Evidence**:
- Verified: plan approved — owner "y" this session.
- Verified: focused deploy tests pass — 71/71 — command output this session.
- Verified: `npm run check` green — typecheck + lint + prettier + 836/836 tests — command output this session.
- Verified: change review round 2 clean — `Change review #2: no findings`; report `.agents/reports/verification-findings.md` this session.

**Execution Rules**:
- Follow the plan file; owner docs (manual) in Finnish per conventions.md; change review before HANDOFF.

**Current Status / TODOs**:
- [x] plan written, reviewed (skipped — Complexity 1-3), approved by owner
- [x] implement plan
- [x] `npm run check` green
- [x] change review (2 rounds)
- [ ] owner manual verification on mini (tag test, before commit)

**Blockers**: None

**Files Modified**: server/deploy-scan.ts, tests/server/deploy.test.ts, docs/ki/{conventions.md,server/05-monitoring-and-cli.md}, docs/manual/02-reference.md, docs/plans/roadmap.md, docs/work-log.md
**Plan**: .agents/plans/deploy-status-tag.md
**Git Context**: `2ab4501` record why list urls deploy verification (head)
**Cycle**: Started 2026-12-01 21:10; Finished -; Plan rounds 0 (skipped — Complexity 1-3); Change rounds 2; Owner steps 0/2

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-01 20:42] [nxd] [main] why source list URLs (roadmap item 10)

**Objective & Rationale**: roadmap item 10 — extend `why` so it also shows which downloaded blocklist URLs contain the queried domain. The server keeps no per-list provenance inside the CDB, so the command scans the current list files for the profile-relevant categories.

**Implementation Plan Summary**:
- Plan: [why-list-sources.md](file:///Users/markus/nxd/.agents/plans/why-list-sources.md) — approved by owner 2026-12-01.
- Extend `why` with a `list urls` row; scan only the categories that affect the selected profile and map hits through the `lists` table and `listFileName`.
- Share one exact/and-below host matcher between own rules, whitelist rules and list-file provenance.
- Update tests, command help, KI docs and Finnish owner docs in the same commit.

**Walkthrough Summary**:
- Gathered the `why` flow, list parsing and CDB decision paths before drafting.
- Plan review ran 2 rounds: 5 findings fixed in round 1, no findings in round 2.
- Owner approved the plan this session.
- Implemented the shared `nameRuleMatches` helper, `core/lists/provenance.ts`, the `sources` field in `getWhy`, the `list urls` output and the command-list help text.
- Worker chunks updated the unit/command tests and the KI/Finnish docs; parent verified the focused tests, full check and diffs.
- Change review ran 2 rounds: 1 low owner-doc wording finding fixed, then no findings.
- `npm run check` is green: typecheck, lint, format and 833 tests.
- Owner verified on mini after push: deploy `0238576`, `deploy status` in sync, `file-check accept`, `check` OK and `why x.pongo.hs.fi` showed the ads list URL.

**Evidence**:
- Verified: plan approved — owner "approved, start implementation" this session.
- Verified: plan review round 2 clean — `Plan review #2: no findings`; reports in `.agents/reports/plan-review-why-list-sources*.md`.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: focused tests pass — 39/39 across validate, provenance, domain, why and command-list tests — command output this session.
- Verified: change review round 2 clean — `Change review #2: no findings`; report `.agents/reports/verification-findings.md` this session.
- Verified: `npm run check` green — typecheck + lint + prettier + 833/833 tests after the owner-doc wording fix — command output this session.
- Verified: owner server steps passed — deploy output `deployed 0238576`, `deploy status` showed `repo: 0238576 · deployed: 0238576` in sync, `file-check accept` saved the baseline and `check` was all OK including `Files · OK` — owner-pasted output this session.
- Verified: `why nxd_markus default x.pongo.hs.fi` showed `list urls · 1` and `ads · file:///opt/nxd/dns/lists/nxd-ads.txt` — owner-pasted output this session.

**Execution Rules**:
- Follow the plan file; owner docs (manual) in Finnish per conventions.md; change review before HANDOFF.

**Current Status / TODOs**:
- [x] plan written, reviewed (2 rounds), approved by owner
- [x] implement plan steps 1–7
- [x] `npm run check` green
- [x] change review (2 rounds)
- [x] owner manual verification after push — passed

**Blockers**: None

**Files Modified**: commands/checks/why.ts, core/cdb/decide.ts, core/checks/domain.ts, core/lists/{provenance,whitelist}.ts, core/pure/validate.ts, core/system/command-list.ts, docs/ki/{conventions.md,core/01-shared-core.md,server/02-profiles-and-filtering.md,server/05-monitoring-and-cli.md}, docs/manual/{02-reference.md,03-troubleshooting.md}, docs/plans/roadmap.md, tests (commands/checks/why, core/checks/domain, core/lists/provenance, core/pure/validate, core/system/command-list), docs/work-log.md
**Plan**: .agents/plans/why-list-sources.md
**Git Context**: `0238576` show source list urls in why (head, pushed)
**Cycle**: Started 2026-12-01 19:57; Finished 2026-12-01 20:42; Plan rounds 2; Change rounds 2; Owner steps 5/5

**Verification Status**: Verified - No Issues
**Pushed**: Yes (`0238576`)
**Deployed**: Yes (`0238576`)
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

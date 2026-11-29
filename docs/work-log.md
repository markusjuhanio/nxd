## [2026-11-29 23:36] [nxd] [main] international scam brands

**Objective & Rationale**: the scam scanner's brand table held Finnish brands only, so a real Apple support scam scanned 2026-11-29 came out `review` — "copied brand is not in the seed table" — and no block was proposed. Owner approved adding all international brands from the agreed list on 2026-11-29.

**Implementation Plan Summary**:
- Plan `.agents/plans/scam-brands-international.md` — approved by owner 2026-11-29 (Medium mode, Complexity 2/10, plan review skipped per mode).
- `core/scamwatch/verdicts.ts`: `SCAM_BRANDS` `// international` section grows to 29 brands (owner's uncommitted `apple`/`microsoft` + 27 more); official domains verified via scout this session.
- `core/scamwatch/scanner.ts`: prompt line "Known Finnish brands" → "Known brands".
- `tests/core/scamwatch/discovery.test.ts`: ct query count 16 → 43 + comment.
- KI wording "Finnish brand" → "brand" in `docs/ki/core/01-shared-core.md`, `docs/ki/server/05-monitoring-and-cli.md` (×2), `docs/ki/server/04-operations-and-deploy.md`.

**Walkthrough Summary**:
- Owner ran `scan-domain 1amk1amna.pages.dev` (real Apple support scam): verdict `review`, outcome `scam`, confidence `high`, reason "copied brand is not in the seed table" — worked as designed; Apple was not in `SCAM_BRANDS` so no candidate/block.
- Explained the mechanism (`evaluateScanOutput` requires a seed-table brand for `candidate`); owner picked "all of them" from the suggested international brand list.
- Scout verified official domains for all 27 new brands (postnord.fi/.com, trezor.io, amazon .com/.de/.co.uk, dhl .com/.de, ebay .com/.co.uk/.de, google .com/.fi, steam steampowered.com+steamcommunity.com; ledger.com kept per note).
- Implemented: `SCAM_BRANDS` international section now 29 brands alphabetical; scanner prompt "Known brands"; ct test count 16→43; "Finnish brand" wording removed in 3 KI files + `discovery.ts` header comment + owner manual `docs/manual/02-reference.md` (two Finnish phrases → known-brand wording).
- Change review 2 rounds (fast-review): round 1 found 2 low (owner manual still said "suomalainen brändi", stale discovery.ts header comment) — both fixed; round 2 no findings.

**Evidence**:
- Verified: owner approval — "y" this session after PLAN-CHAT.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: owner's uncommitted `apple`/`microsoft` edit present in `core/scamwatch/verdicts.ts` — `git diff` this session; also noted in the previous work-log entry ("do not revert").
- Verified: official domains — scout report this session (postnord.fi, trezor.io verified; rest well-established, ledger.com noted not re-fetched).
- Verified: `npm run check` green — 806 tests pass, 0 fail — command output this session.
- Verified: ct keyword count 43 — independent recompute by the review subagent + the updated test.
- Verified: change review round 2 clean — `Change review #2: no findings`; report `.agents/reports/verification-findings.md`.

**Execution Rules**:
- Follow the plan file; owner docs (manual) in Finnish per conventions.md; change review before HANDOFF.
- Do not revert the owner's `apple`/`microsoft` lines — this task extends them.

**Current Status / TODOs**:
- [x] plan written, approved by owner
- [x] implement plan steps 1–5 (verdicts.ts brands, scanner.ts wording, test count, KI wording)
- [x] `npm run check` green
- [x] change review (2 rounds, round 2 clean)
- [x] owner manual verification after push (`scan-domain apple.com` → `answer · host is official`, no scan spent) — owner output this session, deployed 035b78b

**Blockers**: None

**Files Modified**: `core/scamwatch/verdicts.ts` (incl. owner's pre-existing apple/microsoft lines), `core/scamwatch/scanner.ts`, `core/scamwatch/discovery.ts` (comment), `tests/core/scamwatch/discovery.test.ts`, `docs/ki/core/01-shared-core.md`, `docs/ki/server/04-operations-and-deploy.md`, `docs/ki/server/05-monitoring-and-cli.md`, `docs/manual/02-reference.md`
**Plan**: .agents/plans/scam-brands-international.md
**Git Context**: 035b78b add international brands to scam scanner (HEAD, pushed); f1d32b4 finalize api system check route
**Cycle**: Started 2026-11-29 23:36; Finished 2026-11-29; Plan rounds - (Medium: self-checklist); Change rounds 2; Owner steps 1/1

**Verification Status**: Verified - No Issues
**Pushed**: Yes (035b78b)
**Deployed**: Yes (035b78b — owner `deploy` output: `deployed 035b78b`)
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

## [2026-11-29 01:07] [nxd] [main] scan auto-publish + revalidation (roadmap 6d task 2)

**Objective & Rationale**: roadmap item 6d task 2 — `candidate` scan verdicts auto-publish into `scan_entries`, expiring entries revalidate by rescan, `check`/`scan-queue` show the state. Owner decisions on record: expiry 7 days, manual `scan-domain` candidates auto-publish too, the publish decision is the fixed `candidate` rule, no public scanner.

**Implementation Plan Summary**:
- Plan `.agents/plans/scan-auto-publish.md` — approved by owner 2026-11-29 (plan review: 2 rounds, 7 findings fixed, round 2 clean).
- Auto-publish on `candidate` inside `processScanQueue` (covers cron + inline `scan-domain`) via new `scanEntryPublish` (source `scan`, 7-day expiry, skips `closed` rows and active `manual` rows, audit `scan-entries publish`); revalidation queues `source='scan'` entries inside their last 24 h via a `revalidate_ms` queue column — `candidate` extends, `rejected`/terminal precheck closes the scan-sourced row, errors expire on schedule; manual entries never revalidate; revalidation requests honor the queue caps.
- Visibility: `check` DOMAIN SCAN Entries row (`unknown` when the store is unreadable), `scan-queue` entries block + revalidate marks, `review` verdicts join the review queue, verdict-aware `scan-domain` closing line, stale "blocks nothing" texts updated.

**Walkthrough Summary**:
- Implemented in self + 2 worker chunks (tests, KI docs); Finnish owner docs + README by main agent.
- Change review round 1: 5 findings (3 medium, 2 low) — in-flight scan could overwrite/close a manual entry (fixed: publish skips active `manual` rows, revalidation close is `source='scan'`-only), revalidation bypassed queue caps (fixed: same caps, retry next minute), scan-domain closing line contradicted a blocked precheck (fixed: `the existing block stays`; publish outcome kept as entry read-back — equivalent signal, cdb publish self-heals), `scanEntries` made nullable per plan (`unknown` render), review error text neutralized. Round 2: 1 low (KI docs missed the new skips/`unknown`) — docs updated. Round 3: no findings.
- `npm run check` green — typecheck + lint + prettier + 799 tests.

**Evidence**:
- Verified: `npm run check` green — 799 tests, 0 failures — command output this session (after all review fixes).
- Verified: change review round 3 `no findings` — `.agents/reports/verification-findings.md`; review-gate marked.
- Verified: plan approved — owner "sy" this session.

**Execution Rules**:
- Follow the plan file; owner docs in Finnish per conventions.md.

**Current Status / TODOs**:
- [x] implement plan steps 1–10
- [x] npm run check green
- [x] change review (3 rounds, clean) + review-gate
- [x] commit + push (71cd868)
- [x] mark roadmap 6d-2 done
- [x] owner manual verification after push — all 6 steps passed on mini (deploy 71cd868, file-check accept, check Entries row, scan-queue entries block via test.invalid probe, scan-entries list, scan-domain example.com → rejected + "nothing was blocked")

**Blockers**: None

**Files Modified**: core/lists/entries.ts, core/scamwatch/{queue,scanner,verdicts}.ts, core/checks/check.ts, core/system/command-list.ts, commands/checks/{check-all,scan-domain,scan-queue,scan-worker}.ts, tests (queue/entries/check/check-all/scan-queue/scan-domain/scanner/command-list), docs/ki (conventions, 01-shared-core, 04, 05), docs/manual (01, 02, 03), README.md, docs/plans/roadmap.md
**Plan**: .agents/plans/scan-auto-publish.md
**Git Context**: 71cd868 auto-publish candidate scans and revalidate entries
**Cycle**: Started 2026-11-29 00:20; Finished 2026-11-29 10:51; Plan rounds 2; Change rounds 3; Owner steps 6/6

**Verification Status**: Verified - No Issues
**Pushed**: Yes (71cd868)
**Deployed**: Yes (71cd868)
**Status**: Done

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

## [2026-11-28 23:40] [nxd] [main] rename block-entries to scan-entries

**Objective & Rationale**: owner picked the scan-* command family name over the generic block-entries — `scan-entries` sorts inside the SCAN section and describes where the entries come from; semantics unchanged.

**Implementation Plan Summary**:
- Same rename shape as the morning's scam→block pass: `block_entries`→`scan_entries` (openStore migration now copies rows from BOTH legacy names `scam_entries` and `block_entries`), command → `scan-entries` between scan-domain and scan-queue, module stays `core/lists/entries.ts` with `scanEntry*`/`sweepScanEntries`/`SCAN_ENTRY_*`/`ScanEntry*` names.

**Walkthrough Summary**:
- Code: db.ts table + helpers renamed, migration rewritten as a loop over both legacy table names; entries.ts/blocklist.ts/scan-worker/command-list/restore/links/whitelist/sources comments + hints renamed; error text `no scan entry:`; audit strings `scan-entries *`.
- Tests: all renamed via sed + manual fixes (sorted table lists, command-list golden moved to alphabetical spot, migration test now loops both legacy names); `npm run check` green — 778 tests.
- Docs worker: KI + Finnish manual + README + roadmap renamed to scan_entries/scan-entries with the full scam→block→scan history chain.

**Evidence**:
- Verified: `npm run check` green — 778 tests — command output this session.
- Verified: exec bit kept on scan-entries.ts (`git mv`); no stale block_* references outside intentional history/migration literals.
- Verified: change review round 1 clean — `Change review #1: no findings`.
- Verified: live deploy + second migration on mini — owner output this session: `deployed 26ded10`, `check` all OK, `sudo scan-entries` listed the migrated `example.com` row (from `block_entries`).

**Execution Rules**: owner docs in Finnish per conventions.md.

**Current Status / TODOs**:
- [x] rename block_entries/block-entries → scan_entries/scan-entries (code + tests + docs)
- [x] npm run check (778 tests green)
- [x] change review + review-gate (round 1: no findings)
- [x] commit + push (26ded10)
- [x] owner deploy + `sudo scan-entries` shows the migrated rows — deployed 26ded10, check all OK, example.com + wikipedia.org listed (both closed — removed in testing)

**Blockers**: None

**Files Modified**: core/store/db.ts, core/lists/{entries,blocklist,sources,whitelist}.ts, core/scamwatch/{intake,scanner,verdicts}.ts, commands/checks/{scan-entries.ts (renamed),scan-domain.ts,scan-worker.ts}, core/system/{command-list,restore}.ts, server/links, tests (db/blocklist/entries/scan-entries/scan-domain/scanner/command-list), docs/ki (conventions, 01-shared-core, 02/04/05), docs/manual (01, 02), README.md, docs/plans/roadmap.md
**Plan**: None (direct owner request)
**Git Context**: 26ded10 rename block entries to scan entries; 82328b1 finalize block-entries rename; 08238b1 rename scam entries to generic block entries
**Cycle**: Started 2026-11-28 23:40; Finished 2026-11-28 23:50; Plan rounds -; Change rounds 1; Owner steps 3/3

**Verification Status**: Verified - No Issues
**Pushed**: Yes (26ded10)
**Deployed**: Yes (26ded10)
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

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
- Unverified: live migration on mini (block_entries → scan_entries keeps the example.com row) — owner deploys and runs `sudo scan-entries`.

**Execution Rules**: owner docs in Finnish per conventions.md.

**Current Status / TODOs**:
- [x] rename block_entries/block-entries → scan_entries/scan-entries (code + tests + docs)
- [x] npm run check (778 tests green)
- [x] change review + review-gate (round 1: no findings)
- [ ] commit + push
- [ ] owner deploy + `sudo scan-entries` shows the migrated example.com row

**Blockers**: None

**Files Modified**: core/store/db.ts, core/lists/{entries,blocklist,sources,whitelist}.ts, core/scamwatch/{intake,scanner,verdicts}.ts, commands/checks/{scan-entries.ts (renamed),scan-domain.ts,scan-worker.ts}, core/system/{command-list,restore}.ts, server/links, tests (db/blocklist/entries/scan-entries/scan-domain/scanner/command-list), docs/ki (conventions, 01-shared-core, 02/04/05), docs/manual (01, 02), README.md, docs/plans/roadmap.md
**Plan**: None (direct owner request)
**Git Context**: 82328b1 finalize block-entries rename; 08238b1 rename scam entries to generic block entries
**Cycle**: Started 2026-11-28 23:40; Finished -; Plan rounds -; Change rounds -; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-11-28 22:41] [nxd] [main] drop empty nxd-scamwatch list, rename to block-entries

**Objective & Rationale**: owner review of the deployed 6d-1 work — the `nxd-scamwatch.txt` placeholder never held entries and the expiring-block mechanism should be generic, not scam-only.

**Implementation Plan Summary**:
- Remove `core/lists/custom/nxd-scamwatch.txt` + its `LIST_SOURCES` row; permanent picks go to `nxd-threat.txt`, expiring ones to the store table.
- Rename `scam_entries`/`scam-entries` → `block_entries`/`block-entries` (owner-picked name) so the mechanism serves other temporary blocks later; table-rename migration in `openStore`.

**Walkthrough Summary**:
- Removal (pushed `cafe10b`): file deleted (4 comment lines, zero entries), catalog 16→15 urls, scan-domain/scanner approval hints now point at the entries command or `nxd-threat.txt`, docs/KI/README/roadmap updated. Change review round 1: 1 low (Finnish phrasing — fixed); round 2: no findings.
- Rename (uncommitted): `scam_entries`→`block_entries` with a copy-and-drop migration in `openStore` (INSERT OR IGNORE + DROP — the schema-created new table would have blocked a RENAME); module → `core/lists/entries.ts` (`blockEntry*`/`sweepBlockEntries`/`BLOCK_ENTRY_*`); `canonicalScanHost` → new `core/lists/host.ts`; `officialScanHost` → `verdicts.ts`; command → `block-entries.ts` (exec bit kept); all guards identical. One accepted new edge: `core/lists/entries.ts` imports `officialScanHost`/`SCAM_BRANDS` from `core/scamwatch/verdicts.ts` (pure module — acyclic; documented in the file header).
- Tests: all renamed + one new migration test (legacy `scam_entries` table + row → `block_entries`, row preserved, second open no-op). `npm run check` green — 778 tests.
- Change review round 1: 2 low — plan Manual Verification could not prove the live `example.com` row survives (rewrote steps: `block-entries` list first, add/dig/remove on `wikipedia.org`) and a KI line claiming intake imports `canonicalScanHost` (fixed). Round 2: no findings.

**Evidence**:
- Verified: `npm run check` green — 778 tests — command output this session.
- Verified: change review round 2 clean for both parts — `Change review #2: no findings` (rename) and earlier for the removal; report `.agents/reports/verification-findings.md`.
- Verified: migration preserves rows — `openStore migrates a legacy scam_entries table into block_entries` test passes.
- Verified: live deploy + migration on mini — owner output this session: `deployed 08238b1`, `check` all OK, `sudo block-entries` listed the migrated `example.com` row; add→`0.0.0.0`→list→remove cycle on `wikipedia.org` passed.

**Execution Rules**: owner docs in Finnish per conventions.md.

**Current Status / TODOs**:
- [x] remove nxd-scamwatch.txt + wiring + docs (pushed cafe10b)
- [x] rename scam_entries/scam-entries → block_entries/block-entries (table migration, module move, command, tests, docs)
- [x] npm run check + change review for the rename (778 tests, review clean)
- [x] commit + push the rename (08238b1)
- [x] owner manual verification after push — deploy 08238b1, check all OK, `block-entries` listed the migrated `example.com` row (state `closed` — removed during earlier testing, data kept); add/dig/list/remove cycle on `wikipedia.org` passed (real IPs → `0.0.0.0` → removed)

**Blockers**: None

**Files Modified**: core/store/db.ts, core/lists/{entries.ts (moved from core/scamwatch/),host.ts (new),blocklist.ts,sources.ts,whitelist.ts}, core/scamwatch/{intake.ts,verdicts.ts,queue.ts,discovery.ts,scanner.ts}, commands/checks/{block-entries.ts (renamed),scan-worker.ts,scan-queue.ts,scan-domain.ts}, core/system/{command-list.ts,restore.ts}, server/links, tests (db/blocklist/entries/block-entries/queue/scanner/scan-domain/command-list), docs/ki (conventions, 01-shared-core, 02/04/05/06), docs/manual (01, 02), README.md, docs/plans/roadmap.md, .agents/plans/scam-entries.md
**Plan**: .agents/plans/scam-entries.md (follow-up note added — read scam-* names as block-*)
**Git Context**: d0fbd84 add scam block entries with expiry; cafe10b remove empty nxd-scamwatch list file; 08238b1 rename scam entries to generic block entries
**Cycle**: Started 2026-11-28 22:21; Finished 2026-11-28 22:55; Plan rounds -; Change rounds 2+2; Owner steps 7/7

**Verification Status**: Verified - No Issues
**Pushed**: Yes (08238b1)
**Deployed**: Yes (08238b1)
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

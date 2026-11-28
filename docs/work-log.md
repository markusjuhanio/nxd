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
- Unverified: live migration on mini — owner runs the plan's Manual Verification after push (`sudo block-entries` must list the migrated `example.com` row first).

**Execution Rules**: owner docs in Finnish per conventions.md.

**Current Status / TODOs**:
- [x] remove nxd-scamwatch.txt + wiring + docs (pushed cafe10b)
- [x] rename scam_entries/scam-entries → block_entries/block-entries (table migration, module move, command, tests, docs)
- [x] npm run check + change review for the rename (778 tests, review clean)
- [ ] commit + push the rename
- [ ] owner manual verification after push (plan steps now use block-entries + wikipedia.org)

**Blockers**: None

**Files Modified**: core/store/db.ts, core/lists/{entries.ts (moved from core/scamwatch/),host.ts (new),blocklist.ts,sources.ts,whitelist.ts}, core/scamwatch/{intake.ts,verdicts.ts,queue.ts,discovery.ts,scanner.ts}, commands/checks/{block-entries.ts (renamed),scan-worker.ts,scan-queue.ts,scan-domain.ts}, core/system/{command-list.ts,restore.ts}, server/links, tests (db/blocklist/entries/block-entries/queue/scanner/scan-domain/command-list), docs/ki (conventions, 01-shared-core, 02/04/05/06), docs/manual (01, 02), README.md, docs/plans/roadmap.md, .agents/plans/scam-entries.md
**Plan**: .agents/plans/scam-entries.md (follow-up note added — read scam-* names as block-*)
**Git Context**: cafe10b remove empty nxd-scamwatch list file; d0fbd84 add scam block entries with expiry
**Cycle**: Started 2026-11-28 22:21; Finished -; Plan rounds -; Change rounds 2+2; Owner steps -/-

**Verification Status**: Verified - No Issues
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

## [2026-11-28 15:05] [nxd] [main] background discovery and reporting (roadmap 6b)

**Objective & Rationale**: roadmap item 6b — background candidate discovery for the private scam scanner (crt.sh CT + Traficom RSS) feeding the existing scan queue, plus owner-visible reporting.

**Implementation Plan Summary**:
- Plan `.agents/plans/background-discovery.md` — approved by owner.
- New `scan-discover` cron command (hourly, `23 * * * *`) → `core/scamwatch/discovery.ts` adapters → `submitBackgroundScan` into the `background` lane; `scan_discovery` seen/flag table + `source`/`reviewed_ms` columns in queue.sqlite.
- Reporting: `scan-queue` gains source lines, discovery block, REVIEW block and `review <host>`; `check` warns `scan-review` + `Scam review` row + `Discovery` last-run row.
- Owner decisions: ScanMalware and OpenPhish dropped; hourly interval; count-only check warning; Traficom unknown-brand article flags; Tori added to `SCAM_BRANDS`; CT query list derived from the brand table.

**Walkthrough Summary**:
- Implemented in self + worker chunks: core (verdicts/intake/queue/discovery/context), commands (scan-discover, scan-queue), check/jobs/command-list, server wiring (links + cron), docs (KI + Finnish manual), tests.
- Owner mid-task requests folded in: Tori brand (`tori.fi`), CT queries derived from `SCAM_BRANDS` with substring-cover filtering (16 queries), Traficom English feed question answered (Finnish feed kept).
- Change review round 1: 11 findings (6 medium, 5 low) — all fixed (fetch-attempt cap, multi-word brand matching, title sanitizing, usage-before-runJob, error conventions, Finnish sentences, command-list row, plan notes for owner deviations). Round 2: no findings.
- Post-deploy tweak (owner request): `scan-queue` newest rows are now one compact line per host (state · outcome · verdict · source · time, error text indented below); fast-review round 2 clean.
- Post-deploy tweaks round 2 (owner requests): source `-` → `manual` for owner-submitted scans; `Scam scan` row renamed `Scam review` (label field widened to 11 chars to keep the `·` column aligned); new `Discovery` row in `check` shows each source's last successful run age via `scanQueueStatus.discoveryRuns` (`scan_discovery` kind='source' rows). Change review round 1: 1 style finding (label overflow — fixed); round 2: no findings.

**Evidence**:
- Verified: `npm run check` green — typecheck + lint + prettier + 761 tests, 0 failures — command output this session.
- Verified: change review round 2 clean — `Change review #2: no findings` (subagent 1d8a79c4); report `.agents/reports/verification-findings.md`.
- Verified: plan Manual Verification steps are all "after push" — pending deploy.
- Unverified: live crt.sh/Traficom fetch behavior on the server — owner runs `sudo scan-discover` after deploy (plan step).

**Execution Rules**:
- Follow the plan file; owner docs (manual) in Finnish per conventions.md.

**Current Status / TODOs**:
- [x] implement plan steps 1–12
- [x] npm run check green
- [x] change review (code-reviewer) — round 2 clean
- [x] docs updates per plan
- [x] commit + push — 878730a
- [x] deploy to mini + owner manual verification — `deploy status` repo=deployed=878730a; scan-discover/scan-queue/check all OK, cron line installed

**Blockers**: None

**Files Modified**: core/scamwatch/{verdicts,intake,queue,discovery}.ts, core/runtime/context.ts, core/checks/check.ts, core/system/{jobs,command-list}.ts, commands/checks/{scan-discover,scan-queue,check-all}.ts, server/{links,cron/nxd}, tests (7 files), docs/ki (5 files), docs/manual (3 files)
**Plan**: .agents/plans/background-discovery.md
**Git Context**: 878730a add background discovery and reporting for scam scans; 3a6186e finalize; 0bdfbb1 compact scan-queue newest rows; 3b940e5 add discovery last-run row to check
**Cycle**: Started 2026-11-28 14:23; Finished 2026-11-28 15:17; Plan rounds 9; Change rounds 6; Owner steps 4/4

**Verification Status**: Verified - No Issues
**Pushed**: Yes (3b940e5)
**Deployed**: Yes (3b940e5 — owner `deploy` output: deployed 3b940e5, `check` shows `Discovery · ct 41m ago · traficom 33m ago`)
**Status**: Done

## [2026-11-22 21:13] [nxd] [main] Lists row shows unique blocklist.cdb names

**Objective & Rationale**: owner chose "Show unique only" — the `Lists` row `domains` (raw Σ `name_count` ≈ 4.9M, duplicates counted per list) becomes the live `current/blocklist.cdb` record count (≈3.0M), read from its 2048-byte header via new `cdbRecordCount` (`Σ(len >> 1)`).

**Plan**: `.agents/plans/2026-11-22-lists-unique-domains.md` — approved, same session (Size: small).

**Walkthrough Summary**:
- `cdbRecordCount(path)` added to `core/cdb/read.ts`: header-only, validates size + table bounds, `null` on missing/short/invalid.
- `listsStatus.domains` is now `number | null` from `current/blocklist.cdb`; `listsRowText` drops the `M domains` segment when null (no misleading `0.0M`).
- Tests cover count/empty/missing/corrupt cdb and the null/present row text; KI modules + Finnish manual updated.
- Change review #1: 1 low (stale test comment, fixed); #2 clean; gate marked.

**Evidence**:
- Verified: header math `Σ(len >> 1)` = record count — reproduced on a generated 50k-record cdb this session + reviewer repro; `npm run check` 560/560, lint+typecheck+prettier green.
- Verified: mini deploy + plan steps — owner output `deployed 1c9542c`; `Lists · 0h ago · 3.0M domains · fetch 15/15`; `blocklist.cdb: 2993137 names` rounds to the same 3.0M.

**Current Status / TODOs**:
- [x] implement + local checks
- [x] change review (clean, gate marked)
- [x] owner approval → commit + push (`1c9542c`)
- [x] owner: deployed on mini, all 3 plan steps pass

**Blockers**: None

**Files Modified**: `core/cdb/read.ts`, `core/checks/lists.ts`, `tests/core/cdb/read.test.ts`, `tests/core/checks/{lists,check}.test.ts`, `tests/commands/checks/{check-all,check-details}.test.ts`, `docs/ki/{conventions,core/01-shared-core,server/05-monitoring-and-cli}.md`, `docs/manual/03-troubleshooting.md`, `docs/work-log.md`
**Plan**: `.agents/plans/2026-11-22-lists-unique-domains.md`
**Git Context**: `1c9542c` show unique blocklist.cdb count in lists row
**Verification Status**: Verified - No Issues
**Pushed**: Yes (1c9542c)
**Deployed**: Yes (1c9542c)
**Status**: Done

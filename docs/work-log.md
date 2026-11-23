## [2026-11-23 09:11] [nxd] [main] 4d P5 — stale text and dead code

**Objective & Rationale**: roadmap 4d task P5 — base-check W14 list + Part-6 dead exports, `EXPECTED` rebuilt from the owner's `ss` output, `dns/deploy.sh` re-exec branch dropped (owner decision 2026-11-23).

**Plan**: `.agents/plans/2026-11-23-p5-stale-dead-code.md` — approved, implemented, reviewed.

**Implementation Plan Summary**:
- W14 stale text fixed (confirmPartial, `bundle-build`/`config.cdb`, `unwireName`, `check-all.sh` TOP_EXCLUDE, restore-test cite, debugLog cites, node:sqlite watch condition removed).
- Dead code out: `bin.free`/`bin.grep`, `grepHandler`, `parseAccountRows`/`accountsLua`/`ACCTS_C3Z` → `AccountRow[]` literals, `snapshot`/`Snapshot` unexported, `InspectProfile.missing`, `CheckData` avail fields.
- `EXPECTED` rebuilt to the owner's `ss` list (dropped 8080/5399/67/123/5353); `deploy` drops the pre-S11 `dns/deploy.sh` candidate.
- Docs synced: re-exec trio → pair (conventions, KI-04/06, README guard, manuals 02/06), bin row + parseListLine row in 01-shared-core.

**Walkthrough Summary**:
- `npm run check` green (576 tests; probes test pins a dropped port warning; deploy test pins `no deploy script in checkout` + deploy.sh never spawned).
- Change review: round 1 one low (bin row in 01-shared-core still listed grep/free — fixed), round 2 no findings.

**Evidence**:
- Verified: `npm run check` green in-repo; review report `.agents/reports/verification-findings.md` (round 2 "no findings").
- Verified (owner, mini): `deploy` → `deployed 224affe`; `file-check accept` → `baseline saved: 305 entries`; `check` → `Listening · OK`, `Bundle · v70`, Services OK (3/3) — the only warn is the pre-existing `reboot` note.

**Current Status / TODOs**:
- [x] implement P5
- [x] `npm run check` green
- [x] change review — findings fixed through round 2 (clean)
- [x] commit `224affe` + push
- [x] owner: deploy → `file-check accept` → `check` (`Listening · OK`)

**Blockers**: None

**Files Modified**: 31 files — `core/{cdb/names.ts,checks/{check,files,inspect,machine,probes}.ts,runtime/{bin,cli}.ts,system/{commands,restore-test}.ts}`, `server/deploy.ts`, `tests/**` (10 files), `docs/ki/{conventions.md,core/01-shared-core.md,server/{README,04-operations-and-deploy,06-conventions}.md}`, `docs/manual/{02-reference,06-technologies}.md`, `docs/plans/roadmap.md`

**Git Context**: `224affe` drop dead code and trim the listening-port allowlist (pushed)

**Verification Status**: Verified - No Issues
**Pushed**: Yes (224affe)
**Deployed**: Yes (224affe — owner `deploy` output)

**Status**: Done

## [2026-11-24 15:26] [nxd] [main] roadmap 4e S2 bundle fixes

**Objective & Rationale**: roadmap item 4e S2 — the infra scan showed two publishers at once can delete the live bundle version and a failed store reload was never retried.

**Implementation Plan Summary**:
- Shared pid-file lock in `core/runtime/fsx.ts` (`acquireFileLock`/`withFileLock`, dead-pid reclaim, own-pid release) — `.publish.lock` serializes publishes, `deploy.lock` serializes non-`status` deploy runs.
- `maintenance()` sets `loadedVersion` only on `v == nil` or three successful reloads → a failed reload retries next tick.
- Carried bundle members are re-hashed for the MANIFEST from the staged copy, not trusted from the old manifest.

**Walkthrough Summary**:
- Implemented exactly per the approved plan `.agents/plans/s2-bundle-fixes.md`; a scout confirmed no writer exists outside `bundle.ts`/`deploy.ts` for the two locked dirs.
- New `tests/core/runtime/fsx-lock.test.ts` (6 tests), 3 bundle + 3 deploy test additions, `deadPid` helper in `tests/helpers.ts`; KI docs + one Finnish owner-doc sentence updated.
- `npm run check` passes (620 tests); `luac` not installed locally — the one-line Lua change reviewed by the independent review instead.

**Evidence**:
- Verified: `npm run check` all green (tsc + eslint + prettier + `node --test`, 620 tests) — command output this session.
- Verified: docs diff read against the new code — file read this session.
- Unverified: `luac -p server/dnsdist/dnsdist.conf` — `luac` not installed on the Mac; the deploy's `dnsdist --check-config` gate covers it on the server.

**Current Status / TODOs**:
- [x] implementation + local checks + docs
- [x] independent change review (1 round, no findings)
- [x] commit + push (`035b38e`), deployed on mini (owner `deploy` output `deployed 035b38e`)
- [x] owner "Test it yourself" steps on mini — all 6 passed (busy deploy `another deploy is running` + exit 1, `bundle: unchanged`, `check` `Bundle · v82` OK)
- [x] finalize: S2 marked done in `docs/plans/roadmap.md`

**Blockers**: None

**Files Modified**: `core/runtime/fsx.ts`, `core/cdb/bundle.ts`, `server/dnsdist/dnsdist.conf`, `server/deploy.ts`, `tests/helpers.ts`, `tests/core/cdb/bundle.test.ts`, `tests/server/deploy.test.ts`, `tests/core/runtime/fsx-lock.test.ts` (new), `docs/ki/conventions.md`, `docs/ki/core/01-shared-core.md`, `docs/ki/server/01-architecture-and-flow.md`, `docs/ki/server/04-operations-and-deploy.md`, `docs/manual/02-reference.md`, `docs/plans/roadmap.md`, `docs/work-log.md`
**Plan**: `.agents/plans/s2-bundle-fixes.md`

**Verification Status**: Verified - No Issues (`.agents/reports/verification-findings.md`, 1 round)
**Pushed**: Yes (`035b38e`)
**Deployed**: Yes (`035b38e` — owner `deploy` output `deployed 035b38e`)
**Status**: Done
**Git Context**: `035b38e` `serialize publishes and deploys with a pid-file lock`

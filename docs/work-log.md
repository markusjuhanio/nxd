## [2026-11-19 20:41] [nxd] [main] sqlite backup snapshot (roadmap 2b1) — implemented, review clean, owner tests pending

**Objective & Rationale**: Roadmap item 2 task (b1) per the approved plan: `backup-infra` gains a consistent `node:sqlite` `backup()` snapshot of `/var/lib/nxd/data.sqlite` as `state/data.sqlite` in the archive; `restore-test` verifies it. Writers/readers moving to the DB are (b2)/(b3) — out of scope.

**Implementation Plan Summary**:
- `snapshotStore(src, dest)` in `core/store/db.ts` (exported `STORE_SCHEMA` too); `snapshotDataDb` state collector in `core/system/backup-infra.ts` called after `collectState`; `checkRestoreTree` `state/data.sqlite` check in `core/system/restore-test.ts`; KI + roadmap + Repo-checklist coupling updates.

**Walkthrough Summary**:
- All plan files changed as specified; `npm run check` green (493 tests).
- Change review #1: 2 findings — fixed: failed snapshot now removes the partial `state/data.sqlite` (`rmSync` in the `snapshotDataDb` catch) so a broken file cannot ship; KI-04 restore command path fixed to `../state/data.sqlite` (state/ sits next to `files/` at the archive root).
- Change review #2 (delta): no findings.

**Evidence**:
- Verified: `npm run check` green this session (tsc, eslint, prettier, `node --test tests/` 493 pass).
- Verified: `node:sqlite` `backup` export + readOnly-source snapshot behavior probed on the repo-pinned Node before implementing.
- Unverified: real `sudo backup-infra` / `restore-test` on a real archive — owner test steps on mini/Mac (all `after push` in the plan).

**Execution Rules**: none new.

**Current Status / TODOs**:
- [x] Implement per plan Files to change + tests
- [x] `npm run check` + `node --test tests/` green
- [x] Change review (2 rounds, clean)
- [ ] Commit + push (message proposed at HANDOFF)
- [ ] Owner tests on mini/Mac per plan "Test it yourself" (all `after push`)
- [ ] Finalize after tests pass

**Blockers**: None

**Files Modified**: core/store/db.ts, core/system/backup-infra.ts, core/system/restore-test.ts, tests/helpers.ts, tests/core/store/db.test.ts, tests/core/system/backup-infra.test.ts, tests/core/system/restore-test.test.ts, tests/commands/system/restore-test.test.ts, docs/ki/{conventions.md,core/01-shared-core.md,core/README.md,server/04-operations-and-deploy.md,server/05-monitoring-and-cli.md}, docs/plans/roadmap.md
**Plan**: [plan](file:///Users/markus/nxd/.agents/plans/2026-11-19-sqlite-backup-snapshot.md); reports in `.agents/reports/` (plan-review r1–r3, verification-findings.md)
**Git Context**: uncommitted changes on `main` (1 unpushed commit `1ca8398` work-log only, ahead of origin)

**Verification Status**: Verified - No Issues (change review #2 clean; round-1 findings fixed)
**Pushed**: No
**Deployed**: No
**Status**: In progress

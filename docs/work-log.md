## [2026-11-19 20:41] [nxd] [main] sqlite backup snapshot (roadmap 2b1) — done, owner tests passed

**Objective & Rationale**: Roadmap item 2 task (b1) per the approved plan: `backup-infra` gains a consistent `node:sqlite` `backup()` snapshot of `/var/lib/nxd/data.sqlite` as `state/data.sqlite` in the archive; `restore-test` verifies it. Writers/readers moving to the DB are (b2)/(b3) — out of scope.

**Implementation Plan Summary**:
- `snapshotStore(src, dest)` in `core/store/db.ts` (exported `STORE_SCHEMA` too); `snapshotDataDb` state collector in `core/system/backup-infra.ts` called after `collectState`; `checkRestoreTree` `state/data.sqlite` check in `core/system/restore-test.ts`; KI + roadmap + Repo-checklist coupling updates.

**Walkthrough Summary**:
- All plan files changed as specified; `npm run check` green (493 tests).
- Change review #1: 2 findings — fixed: failed snapshot now removes the partial `state/data.sqlite` (`rmSync` in the `snapshotDataDb` catch) so a broken file cannot ship; KI-04 restore command path fixed to `../state/data.sqlite` (state/ sits next to `files/` at the archive root).
- Change review #2 (delta): no findings.
- Committed `32374bb`, pushed; all 6 owner test steps passed on mini/Mac.

**Evidence**:
- Verified: `npm run check` green (tsc, eslint, prettier, `node --test tests/` 493 pass).
- Verified: owner on mini — `deploy` → `deployed: 32374bb`, `file-check accept` baseline saved, `check` OK; `sudo backup-infra` wrote `infra-backup-2026-11-19.tgz.gpg`; archive member count for `./state/data.sqlite` = 1.
- Verified: owner on Mac — `restore-test` on the fetched `.gpg`: `PASS state/data.sqlite`, `result: 25 passed, 0 failed`.

**Execution Rules**: none new.

**Current Status / TODOs**:
- [x] Implement per plan Files to change + tests
- [x] `npm run check` + `node --test tests/` green
- [x] Change review (2 rounds, clean)
- [x] Commit `32374bb` + push
- [x] Owner tests on mini/Mac — all 6 plan steps passed

**Blockers**: None

**Files Modified**: core/store/db.ts, core/system/backup-infra.ts, core/system/restore-test.ts, tests/helpers.ts, tests/core/store/db.test.ts, tests/core/system/backup-infra.test.ts, tests/core/system/restore-test.test.ts, tests/commands/system/restore-test.test.ts, docs/ki/{conventions.md,core/01-shared-core.md,core/README.md,server/04-operations-and-deploy.md,server/05-monitoring-and-cli.md}, docs/plans/roadmap.md
**Plan**: file deleted at Finalize (all "Test it yourself" steps passed); plan-review reports r1–r3 remain in `.agents/reports/`
**Git Context**: `32374bb add sqlite snapshot to infra backups` on `main`, pushed

**Verification Status**: Verified - No Issues (change review #2 clean; owner tests passed)
**Pushed**: Yes (32374bb)
**Deployed**: Yes (32374bb, owner `deploy` output)
**Status**: Done

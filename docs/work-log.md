## [2026-11-19 11:18] [nxd] [main] 5b-1 backups + restore — done

**Objective & Rationale**: Step 5b-1 of `docs/plans/decisions/2026-11-17-core-commands.md`: `backup-infra`, `backup-disk` and `restore-test` convert to the typed core/commands shape, and a failed Pi-hole teleporter export is surfaced instead of swallowed (`teleporter: missing` marker → `TELEPORTER=missing` status line → `teleporter` warn + ` · teleporter missing` row suffix).

**Implementation Plan Summary**:
- `backupInfra(ctx, mode)` → `{out, teleporterMissing}` (+`TELEPORTER_MISSING`, `collectState` returns the flag); `backupDisk(ctx)` → `{child, childOutput, dfLine, errLine, kind}`; `restoreTest`/`checkTree` renamed to `testRestore`/`checkRestoreTree` returning `RestoreOutcome`/`{items,pass,fail}`.
- `execCode` widened to `{code, signal}`; `backupStatus`/`manualBackupStatus` read the optional `TELEPORTER=missing` line; commands own args/rendering/exit mapping.
- Tests: 3 core files rewritten for typed results, 3 new `runMain` command tests pinning exact output; `tests/helpers.ts` gained `signal:` on `SpawnHandler` + `makeBackupFixture`; delegation pairs 13→10.

**Evidence**:
- Verified: `npm run check` — 434/434 tests, tsc/eslint/prettier clean (command output).
- Verified: `trim-stats` already conforms (arg-mapping wrapper over `trimStats`) — untouched.
- Verified: verify-changes round 3 — no findings (`.agents/reports/verification-findings.md`).
- Verified: owner deploy `e24c2f5` + "Test it yourself" steps passed on mini/Mac — `backup-disk` end-to-end, status file without/with simulated `TELEPORTER=missing` (warn appears and clears), real `backup-infra` `.gpg`, `restore-test` 24 passed/0 failed (pasted output). Step 1 (usage check, `before commit`) was skipped by the owner ordering the commit first; step 10's successful run on the real file covers it.

**Current Status / TODOs**:
- [x] Implementation per approved plan; `npm run check` green
- [x] KI sync (`conventions.md` new Repo checklist line, `01-shared-core`, server `04`/`05`/`06`) + owner docs (`03-troubleshooting` warn row, `05-recovery` Seuranta)
- [x] verify-changes: 3 rounds — #1 (1 low, `onTeleporterMissing` hook, fixed), #2 (1 low, stale `backup-infra.ts:242` cite → `:249`, fixed), #3 no findings (`.agents/reports/verification-findings.md`); `npm run check` re-run green after fixes
- [x] HANDOFF → commit `e24c2f5` → push → owner deploy + "Test it yourself" steps (9 `after push` passed; the `before commit` step was superseded by the real-file run)
- [x] Finalize marks (roadmap 5b-1 done, work-log)

**Blockers**: None

**Plan**: `.agents/plans/2026-11-19-s5b1-backups-restore.md`
**Git Context**: main @ e24c2f5 `implement core/commands split step 5b-1`, pushed; uncommitted: this entry + the roadmap 5b-1 mark
**Verification Status**: Verified - No Issues
**Pushed**: Yes (e24c2f5)
**Deployed**: Yes (e24c2f5)
**Status**: Done

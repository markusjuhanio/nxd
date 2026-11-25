## [2026-11-25 08:41] [nxd] [main] scan third pass F3 misc hardening

**Objective & Rationale**: Security-scan third pass (`.agents/reports/security-scan-findings.md`), task F3 of 4: `collect-evidence.mts` resolves tools via PATH on an untrusted server + `SUDO_USER` unvalidated in `chown`; `restore.ts` follows extracted symlinks; `mobileconfig.ts` reuses a corrupt `.uuid` file; `events.ts` `serialized()` dies on a rejecting handler.

**Implementation Plan Summary**:
- `collect-evidence.mts`: `BIN` table of 30 owner-verified absolute paths; `chown --` + `SUDO_USER` shape check (bad → `root`).
- `restore.ts`: `isLinked` `lstatSync` component walk — symlinked member → FAIL `symlinked path in archive` / INFO `symlinked (not followed)`; flagged `files.tgz` not extracted; cert walk via `withFileTypes`.
- `mobileconfig.ts`: `profileUuids` returns cached pair only on uuid shape match, else regenerates.
- `events.ts`: `serialized` gains `.catch(() => {})`, exported for the test. New tests for all four; docs per plan.

**Walkthrough Summary**:
- Plan approved 2026-11-25 (complexity 3/10, plan review skipped); tool paths verified by owner `command -v`/`ls` on mini before approval — `lsmod` corrected to `/usr/bin/`, `lastb` absent on mini (kept, fails empty like today).
- Implemented per plan; `npm run check` green (typecheck, eslint, prettier, 646 tests).
- Change review #1: 1 low (cert walk root itself unguarded — fixed, new fixture case); #2 clean.

**Evidence**:
- Verified: scan findings cites — `.agents/reports/security-scan-findings.md`:75-84, :86-95, :108-117, :119-128, :195-199 (read this session).
- Verified: tool paths — owner `command -v` + `ls` output on mini this session.
- Verified: `npm run check` — 646/646 pass, tsc/eslint/prettier clean (this session).
- Verified: change review #2 clean.

**Execution Rules**: F4 follows; it needs the owner-run "Server checks before F4" first (roadmap item 4e).

**Current Status / TODOs**:
- [x] Plan approved, work-log line written
- [x] Implement + tests + docs per plan
- [x] `npm run check` green
- [x] Change reviews clean (#2 no findings)
- [x] Commit + push (`b8ea0b4`)
- [x] Owner server tests after push (`deploy` `deployed b8ea0b4`, `file-check accept` 313, `check` all OK — passed on `b8ea0b4`)
- [x] Finalize

**Blockers**: None
**Files Modified**: `commands/system/collect-evidence.mts`, `core/system/restore.ts`, `core/profiles/mobileconfig.ts`, `core/system/events.ts`, `tests/core/system/restore.test.ts`, `tests/core/system/events.test.ts`, `tests/core/profiles/mobileconfig.test.ts`, `docs/ki/conventions.md`, `docs/ki/core/01-shared-core.md`, `docs/ki/server/04-operations-and-deploy.md`, `docs/ki/server/05-monitoring-and-cli.md`, `docs/ki/server/06-conventions.md`, `docs/manual/05-recovery.md`, `docs/plans/roadmap.md`, `docs/work-log.md`
**Plan**: `.agents/plans/f3-misc-hardening.md`
**Git Context**: `b8ea0b4` fix silent weak points in evidence, restore, uuid state and live

**Verification Status**: Verified - No Issues
**Pushed**: Yes (b8ea0b4)
**Deployed**: Yes (b8ea0b4)
**Status**: Done

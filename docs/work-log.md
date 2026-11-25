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
- [ ] Commit + push
- [ ] Owner server tests after push (deploy + `check` on mini)
- [ ] Finalize

**Blockers**: None
**Files Modified**: `commands/system/collect-evidence.mts`, `core/system/restore.ts`, `core/profiles/mobileconfig.ts`, `core/system/events.ts`, `tests/core/system/restore.test.ts`, `tests/core/system/events.test.ts`, `tests/core/profiles/mobileconfig.test.ts`, `docs/ki/conventions.md`, `docs/ki/core/01-shared-core.md`, `docs/ki/server/04-operations-and-deploy.md`, `docs/ki/server/05-monitoring-and-cli.md`, `docs/ki/server/06-conventions.md`, `docs/manual/05-recovery.md`, `docs/work-log.md`
**Plan**: `.agents/plans/f3-misc-hardening.md`
**Git Context**: None

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-11-25 08:08] [nxd] [main] scan third pass F2 deploy bundle lock

**Objective & Rationale**: Security-scan third pass (`.agents/reports/security-scan-findings.md`), task F2 of 4: manifest `r`/`s` path fields unvalidated (a `..`/relative path makes root deploy read/write anywhere), MANIFEST member names accepted `/`/`..` (a corrupt manifest's carry-over hard link leaves the bundle dir), `acquireFileLock` unlinked a dead holder's file without re-checking (two live holders possible), `NXD_DEPLOY_REEXEC` undocumented.

**Implementation Plan Summary**:
- `validManifestRow` next to `validLinkRow`: `r` relative, `s` absolute, neither carries a `..` segment; checked with the post-action vocabulary check so apply/status/dry-run all fail before the scan/copy loop, printing `invalid path in server/manifest:` + the row.
- `readManifest` name capture `(.+)` → `([\w.-]+)`: a bad name rejects the whole manifest (reads as absent) so a corrupt member never reaches the carry-over `linkSync`.
- `acquireFileLock` captures the seen lock text; `lockHolderDead(path, text)` judges that text; the file unlinks only when a fresh read still equals it; the residual sub-ms window is documented in conventions.md + KI-04 (`NXD_DEPLOY_REEXEC` documented on the deploy-lock bullet).
- New tests: deploy.test.ts manifest-path rejection case (4 bad rows, apply + status), bundle.test.ts traversal-name case; docs: conventions checklist, KI-04, KI-CORE-01, 02-reference (Finnish).

**Walkthrough Summary**:
- `npm run check` green (typecheck, eslint, prettier, 644 tests) after a prettier --write fix on the new deploy test.
- Change review #1: 1 low (Finnish owner-docs sentence dropped `on oltava` — fixed); #2 clean.

**Evidence**:
- Verified: `npm run check` — 644/644 pass, tsc/eslint/prettier clean (this session).
- Verified: scan findings cited — `.agents/reports/security-scan-findings.md` (deploy.ts:63-73, bundle.ts:89-94/208/215, fsx.ts:195, deploy.ts:363/427).
- Verified: change review #2 clean.
- Verified: owner on mini — `deploy` → `deployed 89ebec6` (no `invalid path` line), `bundle-build` → `bundle: unchanged` (1977301 names / 16 / 6 keys), `file-check accept` `baseline saved: 313 entries`, `check` all OK.

**Execution Rules**: F3/F4 are separate roadmap tasks in order (item 4e third pass); F4 has owner-run "Server checks before F4" first.

**Current Status / TODOs**:
- [x] Plan approved, work-log line written
- [x] Implement + tests + docs per plan
- [x] `npm run check` green
- [x] Change reviews clean (#2 no findings)
- [x] Commit + push (`89ebec6`)
- [x] Owner server tests after push (`deploy` `deployed 89ebec6`, `bundle-build` `unchanged`, `file-check accept` 313, `check` all OK — passed on `89ebec6`)

**Blockers**: None
**Files Modified**: `server/deploy.ts`, `core/cdb/bundle.ts`, `core/runtime/fsx.ts`, `tests/server/deploy.test.ts`, `tests/core/cdb/bundle.test.ts`, `docs/ki/conventions.md`, `docs/ki/core/01-shared-core.md`, `docs/ki/server/04-operations-and-deploy.md`, `docs/manual/02-reference.md`, `docs/work-log.md`
**Plan**: `.agents/plans/f2-deploy-bundle-lock.md`
**Git Context**: `89ebec6` fix silent weak points in deploy, bundle and the file lock
**Verification Status**: Verified - No Issues
**Pushed**: Yes (89ebec6)
**Deployed**: Yes (89ebec6)
**Status**: Done

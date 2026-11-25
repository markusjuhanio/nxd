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
- Unverified: owner server tests (`deploy`, `bundle-build`, `check` on mini) — pending after push.

**Execution Rules**: F3/F4 are separate roadmap tasks in order (item 4e third pass); F4 has owner-run "Server checks before F4" first.

**Current Status / TODOs**:
- [x] Plan approved, work-log line written
- [x] Implement + tests + docs per plan
- [x] `npm run check` green
- [x] Change reviews clean (#2 no findings)
- [ ] Commit + push (message needs owner approval)
- [ ] Owner server tests after push (`deploy`, `sudo bundle-build`, `check`)

**Blockers**: None
**Files Modified**: `server/deploy.ts`, `core/cdb/bundle.ts`, `core/runtime/fsx.ts`, `tests/server/deploy.test.ts`, `tests/core/cdb/bundle.test.ts`, `docs/ki/conventions.md`, `docs/ki/core/01-shared-core.md`, `docs/ki/server/04-operations-and-deploy.md`, `docs/manual/02-reference.md`, `docs/work-log.md`
**Plan**: `.agents/plans/f2-deploy-bundle-lock.md`
**Git Context**: None yet
**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-11-25 07:30] [nxd] [main] scan third pass F1 lists fetcher

**Objective & Rationale**: Security-scan third pass (`.agents/reports/security-scan-findings.md`), task F1 of 4: three fetcher weaknesses — `countListNames` counted a terminator-less `||name` line that `parseListLine` drops (health guards wave a ruleless feed through), `file://` confinement bypassed by a symlink inside `listsSrcDir`, and only the final redirect url checked for https.

**Implementation Plan Summary**:
- `countListNames` skips `||` lines with no `^`; `readLocalList` requires a regular file via `lstatSync`; downloads walk redirects manually — every requested url + each resolved `Location` must be `https:` (8 hops max), one `AbortSignal.timeout` bounds the whole chain.
- 7 new tests in `fetch.test.ts`; docs: conventions `parseListLine` line + KI core-01/server-02/server-05 rows; roadmap records the third pass + the 4-task split.

**Walkthrough Summary**:
- `npm run check` green (typecheck, eslint, prettier, 642 tests).
- Change review #1: 2 low (per-hop timeout → hoisted to one signal for the whole chain; tests never pinned `redirect:'manual'` → assert added); #2 clean.

**Evidence**:
- Verified: `npm run check` — 642/642 pass, tsc/eslint/prettier clean (this session, twice).
- Verified: on Node 26 `redirect:'manual'` returns the real 3xx + readable `location`, follow-mode `res.url` is final-hop only — ran both this session.
- Verified: change review #2 clean (`.agents/reports/verification-findings.md`).
- Verified: owner on mini — `deploy` → `deployed 5e8d82d`, `lists-update` `lists: 14/14 ok` + `bundle: v89`, `check` `Lists · fetch 14/14` all OK.

**Execution Rules**: F2–F4 are separate roadmap tasks in order (item 4e third pass); the optional doc lines, archive scrub and hardening extras land in their own tasks.

**Current Status / TODOs**:
- [x] Implement + tests + docs per plan
- [x] `npm run check` green; change reviews clean
- [x] Commit + push (`5e8d82d`)
- [x] Owner server tests after push (`lists-update` `14/14 ok`, `check` green — passed on `5e8d82d`)

**Blockers**: None
**Files Modified**: `core/lists/fetch.ts`, `tests/core/lists/fetch.test.ts`, `docs/ki/conventions.md`, `docs/ki/core/01-shared-core.md`, `docs/ki/server/02-profiles-and-filtering.md`, `docs/ki/server/05-monitoring-and-cli.md`, `docs/plans/roadmap.md`, `docs/work-log.md`
**Plan**: `.agents/plans/f1-lists-fetcher.md`
**Git Context**: `5e8d82d` fix silent weak points in the lists fetcher
**Verification Status**: Verified - No Issues
**Pushed**: Yes (5e8d82d)
**Deployed**: Yes (5e8d82d)
**Status**: Done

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

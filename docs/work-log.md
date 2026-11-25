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
- Unverified: real-feed redirect hops on mini — owner `lists-update` test after push.

**Execution Rules**: F2–F4 are separate roadmap tasks in order (item 4e third pass); the optional doc lines, archive scrub and hardening extras land in their own tasks.

**Current Status / TODOs**:
- [x] Implement + tests + docs per plan
- [x] `npm run check` green; change reviews clean
- [ ] Commit + push
- [ ] Owner server tests after push (`lists-update` `14/14 ok`, `check` green)

**Blockers**: None
**Files Modified**: `core/lists/fetch.ts`, `tests/core/lists/fetch.test.ts`, `docs/ki/conventions.md`, `docs/ki/core/01-shared-core.md`, `docs/ki/server/02-profiles-and-filtering.md`, `docs/ki/server/05-monitoring-and-cli.md`, `docs/plans/roadmap.md`, `docs/work-log.md`
**Plan**: `.agents/plans/f1-lists-fetcher.md`
**Git Context**: None yet
**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-11-24 22:18] [nxd] [main] KI sync: audited 60c75a4..89b695e — no drift

**Objective & Rationale**: `/sync-kis` audit `60c75a4`..`89b695e`: KI specs must match code (`docs/ki/` > code > docs > work log). The range holds only the previous sync's own docs commit — no code change to audit.

**Implementation Plan Summary**:
- No plan — sync skill flow; no subagents needed (zero code files in range).

**Walkthrough Summary**:
- `git log 60c75a4..HEAD` lists only `89b695e`, touching `docs/ki/*` + `docs/work-log.md`; no code commits since the last audited head → no drift, no KI edits.
- Previous entry's open `commit + push` item marked done: `89b695e` is on `origin/main`.

**Evidence**:
- Verified: range `60c75a4..89b695e` contains one commit touching only `docs/` — `git log --name-only 60c75a4..HEAD` this session.
- Verified: working tree clean, `main` even with `origin/main` — `git status --short` empty, `git status -sb` `## main...origin/main`.

**Current Status / TODOs**:
- [x] audit range checked — docs-only commit, no drift
- [ ] commit + push (waiting on owner approval)

**Blockers**: None
**Files Modified**: `docs/work-log.md`
**Plan**: None
**Verification Status**: N/A
**Pushed**: With this commit
**Deployed**: Not needed (docs only, not in `server/manifest`)
**Status**: Done
**Git Context**: audited `60c75a4`..`89b695e`

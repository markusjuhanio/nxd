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
- [ ] owner commit approval, push
- [ ] owner "Test it yourself" steps on mini (after push)
- [ ] finalize: mark S2 done in `docs/plans/roadmap.md`

**Blockers**: None

**Files Modified**: `core/runtime/fsx.ts`, `core/cdb/bundle.ts`, `server/dnsdist/dnsdist.conf`, `server/deploy.ts`, `tests/helpers.ts`, `tests/core/cdb/bundle.test.ts`, `tests/server/deploy.test.ts`, `tests/core/runtime/fsx-lock.test.ts` (new), `docs/ki/conventions.md`, `docs/ki/core/01-shared-core.md`, `docs/ki/server/01-architecture-and-flow.md`, `docs/ki/server/04-operations-and-deploy.md`, `docs/manual/02-reference.md`, `docs/work-log.md`
**Plan**: `.agents/plans/s2-bundle-fixes.md`

**Verification Status**: Verified - No Issues (`.agents/reports/verification-findings.md`, 1 round)
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-11-24 14:13] [nxd] [main] 4e server/links validation

- Task: roadmap item 4e, second-pass — `server/links` row validation + link changes before the prompt. Plan: `.agents/plans/server-links-validation.md` (complexity 3/10).
- Changes: `server/deploy.ts` `validLinkRow` rejects a link name outside `binDir`/`sbinDir` (or a `.`/`..` name) and a target outside `dirname(repoDir)` or with a `..` segment — fails before the scan/copy in all modes, printing the row; `pendingLinks` computes link changes once, driving the pre-`(y/n)` `links to create or repoint:` list (` (replaces an existing file)` marker), the in-sync check (a links-only commit is real work) and the apply loop; 6 new deploy tests; KI-04/KI-05 + Finnish owner docs + a Repo-checklist coupling line.
- Local checks: `npm run check` pass (608 tests).
- Review: verify-changes, 1 round — no findings (`.agents/reports/verification-findings.md`). Gate marked. The finalize docs marks (this entry + roadmap): reviewer 1 round, no findings (`.agents/reports/review-server-links-finalize.md`).
- Pushed: yes (`8deee4b` `validate server/links rows and preview link changes`).
- Deployed: yes — owner `deploy` on mini printed `deployed 8deee4b`; `file-check accept` baseline saved (309 entries); `check` all OK; `deploy status` `repo: 8deee4b · deployed: 8deee4b` + `server is in sync with the repo`.
- Status: **Done**.

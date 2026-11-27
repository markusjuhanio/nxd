## [2026-11-27 14:49] [nxd] [main] manual scam-domain scan implementation

**Objective & Rationale**: implement the first approved slice of roadmap item 6: scan one suspected scam domain manually, keep evidence reviewable, and block nothing automatically.

**Implementation Plan Summary**:
- Plan `.agents/plans/manual-scan-domain.md`; complexity 7/10, `check-plan.sh` passes, independent plan review done (2 rounds — 8 findings fixed, 0 left), owner-approved.
- `scan-domain` on mini calls the Devin API directly, uses Fast mode, writes root-only evidence under `/var/lib/nxd-scan/`, and prepares only a proposed threat-list line.
- Owner copies approved lines into `core/lists/custom/nxd-scamwatch.txt`, commits, pushes and deploys; no direct automatic blocklist commits.
- Later direction recorded in the decision report and roadmap: two Devin cloud lanes, background candidate discovery, GitHub Actions only as fallback, no direct background blocklist commits.

**Walkthrough Summary**:
- Implemented `core/checks/scam-scan.ts` and `commands/checks/scan-domain.ts`; registered the command in `server/links` and the golden command list.
- Added the empty `nxd-scamwatch.txt` threat source and updated the exact 16-source catalog tests.
- Added `devinApiEnv`, `scanDir` and the `devinFetch` test hook to the shared context and fixtures.
- Updated KI docs, Finnish owner docs, the zero-day decision report and roadmap item 6; added the proposal-format coupling to the Repo checklist.
- Change review round 1 found 5 findings (timezone-dependent tests, missing schema/token assertions, missing coupling record, wrong artifact suffix, incomplete continuation record); all were fixed and round 2 found no issues.

**Evidence**:
- Verified: owner approved `.agents/plans/manual-scan-domain.md` — owner confirmation in the planning session.
- Verified: `main` is not ahead of origin — `git status -sb` output this session.
- Verified: `npx prettier --check .`, `npx tsc --noEmit`, `npx eslint .` and `node --test tests/` pass; 676/676 tests pass — command output this session (the unrelated scratch file `.agents/public-page-preview-build.ts` was temporarily moved aside only for ESLint and restored).
- Verified: scan tests also pass with `TZ=Pacific/Kiritimati` — command output this session.
- Verified: change review round 2 reports no findings — `.agents/reports/verification-findings.md` read this session.
- Unverified: real Devin account scan behavior, cost, latency and free-session/monthly-use limits — run the manual verification steps on mini after push and check account/API terms.
- Unverified: real detection accuracy and scan volume — measure after implementation.

**Execution Rules**: no automatic commit, push or DNS/blocklist change; reports and raw scan evidence stay outside the repo; server repo copy remains read-only; owner approval is the first-version safety gate.

**Current Status / TODOs**:
- [x] Update decision report with first-version direction and seven-day campaign watch
- [x] Choose manual `scan-domain` as the first implementation slice
- [x] Draft and validate `.agents/plans/manual-scan-domain.md`
- [x] Finish independent plan review and fix findings
- [x] Ask owner to approve the plan
- [x] Push the existing two decision-report commits
- [x] Implement the approved plan
- [x] Finish independent change review with no open findings
- [ ] Commit and push the implementation
- [ ] Run the six manual verification steps on mini after push

**Blockers**: None

**Files Modified**: `commands/checks/scan-domain.ts`, `core/checks/scam-scan.ts`, `core/lists/custom/nxd-scamwatch.txt`, `core/lists/sources.ts`, `core/runtime/context.ts`, `core/system/command-list.ts`, `server/links`, `tests/commands/checks/scan-domain.test.ts`, `tests/core/checks/scam-scan.test.ts`, `tests/core/lists/sources.test.ts`, `tests/core/system/command-list.test.ts`, `tests/helpers.ts`, `docs/ki/conventions.md`, `docs/ki/core/01-shared-core.md`, `docs/ki/server/05-monitoring-and-cli.md`, `docs/ki/server/06-conventions.md`, `docs/manual/01-manual.md`, `docs/manual/02-reference.md`, `docs/manual/05-recovery.md`, `docs/plans/decisions/2026-11-27-zero-day-scam-detection.md`, `docs/plans/roadmap.md`, `docs/work-log.md`; scratch: `.agents/plans/manual-scan-domain.md`, `.agents/reports/verification-findings.md`
**Plan**: `.agents/plans/manual-scan-domain.md` — approved, implemented
**Git Context**: nxd `main` — uncommitted implementation changes; `f4ea177 update worklog` is the current origin/main head
**Cycle**: Started 2026-11-27 13:33; Finished -; Plan rounds 2; Change rounds 2; Owner steps 0/6

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

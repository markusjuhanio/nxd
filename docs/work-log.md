## [2026-11-27 20:53] [nxd] [main] manual scam-domain scan implementation

**Objective & Rationale**: implement the first approved slice of roadmap item 6: scan one suspected scam domain manually, keep evidence reviewable, and block nothing automatically.

**Implementation Plan Summary**:
- Plan `.agents/plans/manual-scan-domain.md`; complexity 7/10, `check-plan.sh` passes, independent plan review done (2 rounds — 8 findings fixed, 0 left), owner-approved.
- `scan-domain` on mini calls the Devin API directly, uses Lite mode with a 3 ACU cap, writes root-only evidence under `/var/lib/nxd-scan/`, and prepares only a proposed threat-list line.
- Owner copies approved lines into `core/lists/custom/nxd-scamwatch.txt`, commits, pushes and deploys; no direct automatic blocklist commits.
- Later direction recorded in the decision report and roadmap: two Devin cloud lanes, background candidate discovery, GitHub Actions only as fallback, no direct background blocklist commits.

**Walkthrough Summary**:
- Implemented `core/checks/scam-scan.ts` and `commands/checks/scan-domain.ts`; registered the command, added the empty `nxd-scamwatch.txt` threat source, and updated shared context, tests and docs.
- Change review rounds 1-2 fixed the first implementation findings; initial commit `11889a3` was pushed and deployed on mini.
- Fast/default scans failed because the organization was out of quota; the implementation was amended to Lite mode, a 3 ACU cap, and ACU/dollar usage evidence, then committed as `667beba` and deployed.
- The first real Lite scan created a cloud session but local parsing failed because the API returns unprefixed 32-character session ids; session API paths need a `devin-` prefix.
- Fixed session-id handling; change review rounds 3-6 fixed all findings and round 6 reports no issues.

**Evidence**:
- Verified: owner approved `.agents/plans/manual-scan-domain.md` — owner confirmation in the planning session.
- Verified: `667beba use capped lite mode for scan-domain` was pushed and deployed on mini; `file-check`, `file-check accept` and `check` passed — owner-pasted output this session.
- Verified: `/etc/devin-api.env` exists with root-only permissions — owner-pasted output this session.
- Verified: the service-user key is valid and its organization matches `DEVIN_ORG_ID` — owner-pasted API check output this session.
- Verified: Fast/default session creation fails with `billing_restricted` / `out_of_quota`; `free` and `swe-2-1` are not accepted public API modes — owner-pasted API check output this session.
- Verified: the real Devin session list uses unprefixed 32-character simple session ids — owner-pasted API check output this session.
- Verified: `npx prettier --check .`, `npx tsc --noEmit`, `npx eslint .` and `node --test tests/` pass after the session-id fix; 676/676 tests pass — command output this session (the unrelated scratch file `.agents/public-page-preview-build.ts` was temporarily moved aside only for ESLint and restored).
- Verified: change review round 6 reports no findings — `.agents/reports/verification-findings.md` read this session.
- Unverified: real end-to-end Lite scan behavior, cost, latency and whether 3 ACU is enough — run the manual verification steps on mini after the session-id fix is deployed.
- Unverified: real detection accuracy and scan volume — measure after implementation.

**Execution Rules**: no automatic commit, push or DNS/blocklist change; reports and raw scan evidence stay outside the repo; server repo copy remains read-only; owner approval is the first-version safety gate.

**Current Status / TODOs**:
- [x] Update decision report with first-version direction and seven-day campaign watch
- [x] Choose manual `scan-domain` as the first implementation slice
- [x] Draft, review and implement the approved plan
- [x] Commit, push and deploy the initial Fast-mode implementation (`11889a3`)
- [x] Diagnose the Devin billing blocker and amend the scan to the Lite cost test
- [x] Commit, push and deploy the Lite cost-test amendment (`667beba`)
- [x] Fix real Devin session-id handling and finish independent review with no open findings
- [ ] Commit and push the session-id fix
- [ ] Run the seven manual verification steps on mini after push

**Blockers**: None

**Files Modified**: `commands/checks/scan-domain.ts`, `core/checks/scam-scan.ts`, `core/lists/custom/nxd-scamwatch.txt`, `core/lists/sources.ts`, `core/runtime/context.ts`, `core/system/command-list.ts`, `server/links`, `tests/commands/checks/scan-domain.test.ts`, `tests/core/checks/scam-scan.test.ts`, `tests/core/lists/sources.test.ts`, `tests/core/system/command-list.test.ts`, `tests/helpers.ts`, `docs/ki/conventions.md`, `docs/ki/core/01-shared-core.md`, `docs/ki/server/05-monitoring-and-cli.md`, `docs/ki/server/06-conventions.md`, `docs/manual/01-manual.md`, `docs/manual/02-reference.md`, `docs/manual/05-recovery.md`, `docs/plans/decisions/2026-11-27-zero-day-scam-detection.md`, `docs/plans/roadmap.md`, `docs/work-log.md`; scratch: `.agents/plans/manual-scan-domain.md`, `.agents/reports/verification-findings.md`
**Plan**: `.agents/plans/manual-scan-domain.md` — approved, implemented
**Git Context**: nxd `main` — `667beba use capped lite mode for scan-domain` is pushed; the session-id fix is uncommitted
**Cycle**: Started 2026-11-27 13:33; Finished -; Plan rounds 2; Change rounds 6; Owner steps 0/7

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

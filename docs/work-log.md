## [2026-11-27 20:35] [nxd] [main] manual scam-domain scan implementation

**Objective & Rationale**: implement the first approved slice of roadmap item 6: scan one suspected scam domain manually, keep evidence reviewable, and block nothing automatically.

**Implementation Plan Summary**:
- Plan `.agents/plans/manual-scan-domain.md`; complexity 7/10, `check-plan.sh` passes, independent plan review done (2 rounds — 8 findings fixed, 0 left), owner-approved.
- `scan-domain` on mini calls the Devin API directly, uses Lite mode with a 3 ACU cap, writes root-only evidence under `/var/lib/nxd-scan/`, and prepares only a proposed threat-list line.
- Owner copies approved lines into `core/lists/custom/nxd-scamwatch.txt`, commits, pushes and deploys; no direct automatic blocklist commits.
- Later direction recorded in the decision report and roadmap: two Devin cloud lanes, background candidate discovery, GitHub Actions only as fallback, no direct background blocklist commits.

**Walkthrough Summary**:
- Implemented `core/checks/scam-scan.ts` and `commands/checks/scan-domain.ts`; registered the command, added the empty `nxd-scamwatch.txt` threat source, and updated shared context, tests and docs.
- Change review rounds 1-2 fixed the first implementation findings; commit `11889a3` was pushed and deployed on mini.
- Mini verification steps 1-3 passed for the first deployed version, but Fast/default scans failed because the organization is out of quota; API checks showed the service key and organization match, and the dashboard Free mode is not a public API mode.
- Amended the implementation to Lite mode, a 3 ACU cap, and ACU/dollar usage evidence in output, artifacts and docs.
- Change review rounds 3-5 fixed two failure-evidence findings; round 5 reports no issues.

**Evidence**:
- Verified: owner approved `.agents/plans/manual-scan-domain.md` — owner confirmation in the planning session.
- Verified: `11889a3 add manual scan-domain command` was pushed and deployed on mini; `file-check`, `file-check accept` and `check` passed — owner-pasted output this session.
- Verified: `/etc/devin-api.env` exists with root-only permissions — owner-pasted output this session.
- Verified: the service-user key is valid and its organization matches `DEVIN_ORG_ID` — owner-pasted API check output this session.
- Verified: Fast/default session creation fails with `billing_restricted` / `out_of_quota`; `free` and `swe-2-1` are not accepted public API modes — owner-pasted API check output this session.
- Verified: `npx prettier --check .`, `npx tsc --noEmit`, `npx eslint .` and `node --test tests/` pass after the Lite failure-evidence fix; 676/676 tests pass — command output this session (the unrelated scratch file `.agents/public-page-preview-build.ts` was temporarily moved aside only for ESLint and restored).
- Verified: change review round 5 reports no findings — `.agents/reports/verification-findings.md` read this session.
- Unverified: real Lite scan behavior, cost, latency and whether 3 ACU is enough — add Devin credits/quota and run the manual verification steps on mini.
- Unverified: real detection accuracy and scan volume — measure after implementation.

**Execution Rules**: no automatic commit, push or DNS/blocklist change; reports and raw scan evidence stay outside the repo; server repo copy remains read-only; owner approval is the first-version safety gate.

**Current Status / TODOs**:
- [x] Update decision report with first-version direction and seven-day campaign watch
- [x] Choose manual `scan-domain` as the first implementation slice
- [x] Draft, review and implement the approved plan
- [x] Commit, push and deploy the initial Fast-mode implementation (`11889a3`)
- [x] Diagnose the Devin billing blocker and amend the scan to the Lite cost test
- [x] Finish independent change review with no open findings
- [ ] Commit and push the Lite cost-test amendment
- [ ] Run the seven manual verification steps on mini after push

**Blockers**: the Devin organization is out of quota; real Lite scans need owner-added credits or quota.

**Files Modified**: `commands/checks/scan-domain.ts`, `core/checks/scam-scan.ts`, `core/lists/custom/nxd-scamwatch.txt`, `core/lists/sources.ts`, `core/runtime/context.ts`, `core/system/command-list.ts`, `server/links`, `tests/commands/checks/scan-domain.test.ts`, `tests/core/checks/scam-scan.test.ts`, `tests/core/lists/sources.test.ts`, `tests/core/system/command-list.test.ts`, `tests/helpers.ts`, `docs/ki/conventions.md`, `docs/ki/core/01-shared-core.md`, `docs/ki/server/05-monitoring-and-cli.md`, `docs/ki/server/06-conventions.md`, `docs/manual/01-manual.md`, `docs/manual/02-reference.md`, `docs/manual/05-recovery.md`, `docs/plans/decisions/2026-11-27-zero-day-scam-detection.md`, `docs/plans/roadmap.md`, `docs/work-log.md`; scratch: `.agents/plans/manual-scan-domain.md`, `.agents/reports/verification-findings.md`
**Plan**: `.agents/plans/manual-scan-domain.md` — approved, implemented
**Git Context**: nxd `main` — `11889a3 add manual scan-domain command` is pushed; the Lite cost-test amendment is uncommitted
**Cycle**: Started 2026-11-27 13:33; Finished -; Plan rounds 2; Change rounds 5; Owner steps 0/7

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

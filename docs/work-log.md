## [2026-11-27 22:55] [nxd] [main] configurable scan model

**Objective & Rationale**: let the owner choose which Devin mode `scan-domain` uses without editing code, while keeping Lite as the safe default.

**Implementation Plan Summary**:
- Plan `.agents/plans/scan-model-config.md`; Medium mode, complexity 3/10, `check-plan.sh` passes, owner-approved.
- Missing or empty `DEVIN_MODE` keeps `lite`; accepted values are limited to the modes this organization currently accepts.

**Walkthrough Summary**:
- Added optional `DEVIN_MODE` validation to `scan-domain`; missing or empty keeps `lite`, and unsupported values fail before any Devin API request.
- Updated focused tests plus the KI and Finnish owner/recovery docs.
- Local checks and the independent change review pass.

**Evidence**:
- Verified: owner approved `.agents/plans/scan-model-config.md` — owner confirmation this session.
- Verified: `check-plan.sh` prints `plan ok` for the plan — command output this session.
- Verified: `fnm exec --using=.node-version -- npm run check` passed: typecheck, ESLint, Prettier and 683/683 tests — command output this session (the unrelated scratch file `.agents/public-page-preview-build.ts` was temporarily moved aside only for ESLint and restored).
- Verified: change review round 1 reports no findings — `.agents/reports/verification-findings.md` read this session.

**Execution Rules**: validate the mode before any Devin API request; never print the API key, organization id or configured value in errors.

**Current Status / TODOs**:
- [x] Implement configurable scan model
- [x] Run local checks
- [x] Run independent change review
- [ ] Run owner verification after deploy

**Blockers**: None

**Files Modified**: `core/checks/scam-scan.ts`, `tests/core/checks/scam-scan.test.ts`, `docs/ki/server/05-monitoring-and-cli.md`, `docs/manual/02-reference.md`, `docs/manual/05-recovery.md`, `docs/work-log.md`
**Plan**: `.agents/plans/scan-model-config.md` — approved, implemented
**Git Context**: None
**Cycle**: Started 2026-11-27 22:55; Finished -; Plan rounds -; Change rounds 1; Owner steps 0/1

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-11-27 22:06] [nxd] [main] scan report inspection command

**Objective & Rationale**: add a read-only way to inspect scan evidence under `/var/lib/nxd-scan/` without reading root-only files by hand.

**Implementation Plan Summary**:
- Plan `.agents/plans/scan-reports.md`; Medium mode, complexity 3/10, `check-plan.sh` passes, owner-approved.

**Walkthrough Summary**:
- Implemented artifact reading in `core/checks/scam-scan.ts` next to the artifact writer, plus the read-only `scan-reports` command.
- `scan-reports` lists the newest 20 scans; `latest`, a full id or a unique id prefix prints one completed review or a failed scan's saved error and cost data.
- Registered the command and updated command tests, KIs and Finnish owner docs.
- Review round 1 found an unvalidated selector and a stale checks-command count; both were fixed, and round 2 found no issues.
- The command was deployed on mini, and both owner verification steps passed against real scan evidence.

**Evidence**:
- Verified: owner approved `.agents/plans/scan-reports.md` — owner confirmation this session.
- Verified: `fnm exec --using=.node-version -- npm run check` passed: typecheck, ESLint, Prettier and 681/681 tests — command output this session (the unrelated scratch file `.agents/public-page-preview-build.ts` was temporarily moved aside only for ESLint and restored).
- Verified: after the review fixes, targeted typecheck, ESLint, Prettier, scan-reports tests (5/5) and executable-bit tests (2/2) passed — command output this session.
- Verified: change review round 2 reports no findings — `.agents/reports/verification-findings.md` read this session.
- Verified: `85413e7 add scan-reports command` was pushed and deployed on mini; `file-check accept` and `check` passed — owner-pasted output this session.
- Verified: `scan-reports` on mini printed `scan-reports · 5` and five newest-first rows with time, domain, verdict, outcome and short id — owner-pasted output this session.
- Verified: `scan-reports latest` on mini printed the `ylilauta.org` review with verdict, outcome, confidence, `acus: 0`, `cost: -`, evidence, no proposed block entry and `nothing was blocked by scan-domain` — owner-pasted output this session.

**Execution Rules**: read-only command; no DNS, repo, scan-file or deploy-behavior changes beyond installing the new command.

**Current Status / TODOs**:
- [x] Implement `scan-reports` and tests/docs
- [x] Run local checks
- [x] Run independent change review
- [x] Run owner verification after deploy

**Blockers**: None

**Files Modified**: `commands/checks/scan-reports.ts`, `core/checks/scam-scan.ts`, `core/system/command-list.ts`, `server/links`, `tests/commands/checks/scan-reports.test.ts`, `tests/core/system/command-list.test.ts`, `docs/ki/core/01-shared-core.md`, `docs/ki/server/05-monitoring-and-cli.md`, `docs/ki/server/06-conventions.md`, `docs/manual/01-manual.md`, `docs/manual/02-reference.md`, `docs/work-log.md`
**Plan**: `.agents/plans/scan-reports.md` — approved, implemented, owner-verified
**Git Context**: `85413e7 add scan-reports command`
**Cycle**: Started 2026-11-27 21:30; Finished 2026-11-27 22:06; Plan rounds -; Change rounds 2; Owner steps 2/2

**Verification Status**: Verified - No Issues
**Pushed**: Yes (85413e7)
**Deployed**: Yes (85413e7)
**Status**: Done

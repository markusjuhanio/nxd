## [2026-11-28 06:32] [nxd] [main] configurable scan model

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
- Verified: `4a842dc make scan-domain model configurable` was pushed and deployed on mini; `file-check accept` and `check` passed — owner-pasted output this session.
- Verified: `sudo scan-domain example.net` on mini finished with a legitimate verdict, ACU/cost fields and scan file paths, without printing the API key or organization id — owner-pasted output this session.

**Execution Rules**: validate the mode before any Devin API request; never print the API key, organization id or configured value in errors.

**Current Status / TODOs**:
- [x] Implement configurable scan model
- [x] Run local checks
- [x] Run independent change review
- [x] Run owner verification after deploy

**Blockers**: None

**Files Modified**: `core/checks/scam-scan.ts`, `tests/core/checks/scam-scan.test.ts`, `docs/ki/server/05-monitoring-and-cli.md`, `docs/manual/02-reference.md`, `docs/manual/05-recovery.md`, `docs/work-log.md`
**Plan**: `.agents/plans/scan-model-config.md` — approved, implemented, owner-verified
**Git Context**: `4a842dc make scan-domain model configurable`
**Cycle**: Started 2026-11-27 22:55; Finished 2026-11-28 06:32; Plan rounds -; Change rounds 1; Owner steps 1/1

**Verification Status**: Verified - No Issues
**Pushed**: Yes (4a842dc)
**Deployed**: Yes (4a842dc)
**Status**: Done

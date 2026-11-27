## [2026-11-27 21:59] [nxd] [main] scan report inspection command

**Objective & Rationale**: add a read-only way to inspect scan evidence under `/var/lib/nxd-scan/` without reading root-only files by hand.

**Implementation Plan Summary**:
- Plan `.agents/plans/scan-reports.md`; Medium mode, complexity 3/10, `check-plan.sh` passes, owner-approved.

**Walkthrough Summary**:
- Implemented artifact reading in `core/checks/scam-scan.ts` next to the artifact writer, plus the read-only `scan-reports` command.
- `scan-reports` lists the newest 20 scans; `latest`, a full id or a unique id prefix prints one completed review or a failed scan's saved error and cost data.
- Registered the command and updated command tests, KIs and Finnish owner docs.
- Review round 1 found an unvalidated selector and a stale checks-command count; both were fixed, and round 2 found no issues.

**Evidence**:
- Verified: owner approved `.agents/plans/scan-reports.md` — owner confirmation this session.
- Verified: `fnm exec --using=.node-version -- npm run check` passed: typecheck, ESLint, Prettier and 681/681 tests — command output this session (the unrelated scratch file `.agents/public-page-preview-build.ts` was temporarily moved aside only for ESLint and restored).
- Verified: after the review fixes, targeted typecheck, ESLint, Prettier, scan-reports tests (5/5) and executable-bit tests (2/2) passed — command output this session.
- Verified: change review round 2 reports no findings — `.agents/reports/verification-findings.md` read this session.
- Unverified: real output on mini against the existing scan artifacts — owner runs the two planned steps after deploy.

**Execution Rules**: read-only command; no DNS, repo, scan-file or deploy-behavior changes beyond installing the new command.

**Current Status / TODOs**:
- [x] Implement `scan-reports` and tests/docs
- [x] Run local checks
- [x] Run independent change review
- [ ] Run owner verification after deploy

**Blockers**: None

**Files Modified**: `commands/checks/scan-reports.ts`, `core/checks/scam-scan.ts`, `core/system/command-list.ts`, `server/links`, `tests/commands/checks/scan-reports.test.ts`, `tests/core/system/command-list.test.ts`, `docs/ki/core/01-shared-core.md`, `docs/ki/server/05-monitoring-and-cli.md`, `docs/ki/server/06-conventions.md`, `docs/manual/01-manual.md`, `docs/manual/02-reference.md`, `docs/work-log.md`
**Plan**: `.agents/plans/scan-reports.md` — approved, implemented
**Git Context**: None
**Cycle**: Started 2026-11-27 21:30; Finished -; Plan rounds -; Change rounds 2; Owner steps 0/2

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-11-27 21:15] [nxd] [main] manual scam-domain scan implementation

**Objective & Rationale**: implement the first approved slice of roadmap item 6: scan one suspected scam domain manually, keep evidence reviewable, and block nothing automatically.

**Implementation Plan Summary**:
- Plan `.agents/plans/manual-scan-domain.md`; complexity 7/10, `check-plan.sh` passes, independent plan review done (2 rounds — 8 findings fixed, 0 left), owner-approved.
- `scan-domain` on mini calls the Devin API directly, uses Lite mode with a 3 ACU cap, writes root-only evidence under `/var/lib/nxd-scan/`, and prepares only a proposed threat-list line.
- Owner copies approved lines into `core/lists/custom/nxd-scamwatch.txt`, commits, pushes and deploys; no direct automatic blocklist commits.
- Later direction recorded in the decision report and roadmap: two Devin cloud lanes, background candidate discovery, GitHub Actions only as fallback, no direct background blocklist commits.

**Walkthrough Summary**:
- Implemented `core/checks/scam-scan.ts` and `commands/checks/scan-domain.ts`; registered the command, added the empty `nxd-scamwatch.txt` threat source, and updated shared context, tests and docs.
- Fast/default scans failed because the organization was out of quota, so the implementation was amended to Lite mode, a 3 ACU cap, and ACU/dollar usage evidence.
- The first real Lite scan exposed Devin's unprefixed session ids; session-id handling was fixed and deployed as `8faf1b1`.
- Two real Lite scans then completed on mini: `example.com` and `example.org` were both reported legitimate with high confidence, rejected as candidates, and blocked nothing.
- Both completed scans printed `0` ACU and no dollar cost field; change review rounds 1-6 fixed all findings and round 6 reports no issues.

**Evidence**:
- Verified: owner approved `.agents/plans/manual-scan-domain.md` — owner confirmation in the planning session.
- Verified: `8faf1b1 fix devin session id handling` was pushed and deployed on mini; `file-check`, `file-check accept` and `check` passed — owner-pasted output this session.
- Verified: `/etc/devin-api.env` exists with root-only permissions — owner-pasted output this session.
- Verified: Fast/default session creation failed with `billing_restricted` / `out_of_quota`; `free` and `swe-2-1` are not accepted public API modes — owner-pasted API check output this session.
- Verified: the real Devin session list uses unprefixed 32-character simple session ids — owner-pasted API check output this session.
- Verified: the first unfixed Lite cloud session used mode `lite`, later stopped as `suspended` / `inactivity`, and the API reported `0` ACU with no dollar cost field — owner-pasted API check output this session.
- Verified: `sudo scan-domain example.com` completed on mini, printed verdict `rejected`, reason `reported legitimate`, outcome `legitimate`, confidence `high`, `acus · 0`, `cost · -`, evidence paths, and `nothing was blocked yet` — owner-pasted output this session.
- Verified: `sudo scan-domain example.org` completed on mini with the same legitimate/rejected result shape, `acus · 0`, `cost · -`, evidence paths, and `nothing was blocked yet` — owner-pasted output this session.
- Verified: `/var/lib/nxd-scan/` scan files exist with `-rw-------` permissions — owner-pasted output this session.
- Verified: `lists-update` printed `ok 0 file:///opt/nxd/dns/lists/nxd-scamwatch.txt` and `lists: 16/16 ok` — owner-pasted output this session.
- Verified: `npx prettier --check .`, `npx tsc --noEmit`, `npx eslint .` and `node --test tests/` pass after the session-id fix; 676/676 tests pass — command output this session (the unrelated scratch file `.agents/public-page-preview-build.ts` was temporarily moved aside only for ESLint and restored).
- Verified: change review round 6 reports no findings — `.agents/reports/verification-findings.md` read this session.
- Unverified: whether later Devin billing views match the API's zero-ACU scan reports — check billing after usage posts.
- Unverified: real detection accuracy and scan volume — measure when real candidate scans exist.

**Execution Rules**: no automatic commit, push or DNS/blocklist change; reports and raw scan evidence stay outside the repo; server repo copy remains read-only; owner approval is the first-version safety gate.

**Current Status / TODOs**:
- [x] Update decision report with first-version direction and seven-day campaign watch
- [x] Choose manual `scan-domain` as the first implementation slice
- [x] Draft, review and implement the approved plan
- [x] Commit, push and deploy the initial Fast-mode implementation (`11889a3`)
- [x] Diagnose the Devin billing blocker and amend the scan to the Lite cost test
- [x] Commit, push and deploy the Lite cost-test amendment (`667beba`)
- [x] Fix real Devin session-id handling and finish independent review with no open findings
- [x] Commit and push the session-id fix (`8faf1b1`)
- [x] Run the seven manual verification steps on mini after push

**Blockers**: None

**Files Modified**: `commands/checks/scan-domain.ts`, `core/checks/scam-scan.ts`, `core/lists/custom/nxd-scamwatch.txt`, `core/lists/sources.ts`, `core/runtime/context.ts`, `core/system/command-list.ts`, `server/links`, `tests/commands/checks/scan-domain.test.ts`, `tests/core/checks/scam-scan.test.ts`, `tests/core/lists/sources.test.ts`, `tests/core/system/command-list.test.ts`, `tests/helpers.ts`, `docs/ki/conventions.md`, `docs/ki/core/01-shared-core.md`, `docs/ki/server/05-monitoring-and-cli.md`, `docs/ki/server/06-conventions.md`, `docs/manual/01-manual.md`, `docs/manual/02-reference.md`, `docs/manual/05-recovery.md`, `docs/plans/decisions/2026-11-27-zero-day-scam-detection.md`, `docs/plans/roadmap.md`, `docs/work-log.md`; scratch: `.agents/plans/manual-scan-domain.md`, `.agents/reports/verification-findings.md`
**Plan**: `.agents/plans/manual-scan-domain.md` — approved, implemented
**Git Context**: `11889a3 add manual scan-domain command`; `667beba use capped lite mode for scan-domain`; `8faf1b1 fix devin session id handling`
**Cycle**: Started 2026-11-27 13:33; Finished 2026-11-27 21:15; Plan rounds 2; Change rounds 6; Owner steps 7/7

**Verification Status**: Verified - No Issues
**Pushed**: Yes (8faf1b1)
**Deployed**: Yes (8faf1b1 — owner `deploy` output `deployed 8faf1b1`; `check` network OK and machine OK)
**Status**: Done

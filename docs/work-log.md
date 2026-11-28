## [2026-11-28 09:11] [nxd] [main] private scan queue pilot

**Objective & Rationale**: build the private scanner core first: safe URL intake, shared cache, one queue, a worker, and hard cost limits. This prepares the later public scanner without opening it yet.

**Implementation Plan Summary**:
- Plan `.agents/plans/scan-queue-private-pilot.md`; Planned mode, complexity 8/10, `check-plan.sh` passes, owner-approved.
- Submitted links are reduced to canonical hosts; query strings, fragments, paths and userinfo are never stored or scanned.
- Clear cases use local prechecks; unclear cases use exact-host cache, dedupe, one-worker scanning and rolling scan/ACU budgets.
- No public endpoint, automatic blocking, background discovery or publishing automation is included in this slice.

**Walkthrough Summary**:
- Wrote and owner-approved the implementation plan after two independent plan-review rounds.
- Implemented canonical intake, exact-host cache, the SQLite queue, one-worker scanning, budgets, cron registration, tests, KI docs and Finnish owner docs.
- Fixed the first change-review findings: budget-limited rows no longer starve later eligible rows, outcome-error scans get the retry backoff, and scan-domain output columns align.
- Local checks and the second independent change review pass.

**Evidence**:
- Verified: owner approved `.agents/plans/scan-queue-private-pilot.md` — owner confirmation in the planning session.
- Verified: `check-plan.sh` prints `plan ok` — command output in the planning session.
- Verified: `npm run check` passed typecheck, ESLint, Prettier and 707/707 tests — command output this session.
- Verified: change review round 2 reports no findings — `.agents/reports/verification-findings.md` and reviewer output this session.
- Verified: deploy installed `923d9a7`; `file-check accept` saved the baseline and `check` passed except the not-yet-run scan-worker job — owner-pasted output this session.
- Verified: cron contains the every-minute root `scan-worker` row — owner-pasted output this session.
- Verified: URL input was reduced to `www.posti.fi`, the answer was official, and no URL parts or scan artifacts were printed — owner-pasted output this session.
- Verified: one real `example.net` scan completed as legitimate/high confidence, wrote evidence files, blocked nothing, and printed no API token or organization id — owner-pasted output this session.
- Verified: the repeated `example.net` submission reused the cached scan result and did not start a second scan — owner-pasted output this session.
- Verified: `scan-queue` showed one `example.net` row, one scan in 24h and 30d, no queue or error rows, correct cache expiry, and no secret or full session URL — owner-pasted output this session.
- Verified: the cron worker recorded a recent successful run with no error — owner-pasted `/var/lib/admin-audit/jobs/scan-worker` output this session.

**Execution Rules**: do not open the public endpoint; do not store query strings, fragments, paths, userinfo or secrets; scan results stay evidence only and never block automatically.

**Current Status / TODOs**:
- [x] Write, check, review and approve the implementation plan
- [x] Implement the private scan queue, cache, worker, budgets, tests and docs
- [x] Run local checks and the independent change review
- [x] Commit and push the implementation after owner approval
- [x] Deploy and run the planned owner verification steps

**Blockers**: None

**Files Modified**: `commands/checks/scan-domain.ts`, `commands/checks/scan-queue.ts`, `commands/checks/scan-worker.ts`, `core/checks/probes.ts`, `core/checks/scam-scan.ts`, `core/checks/scan-queue.ts`, `core/system/command-list.ts`, `core/system/jobs.ts`, `server/cron/nxd`, `server/links`, related tests, KI docs, Finnish owner docs and work-log files
**Plan**: `.agents/plans/scan-queue-private-pilot.md` — approved, implemented, owner-verified
**Git Context**: `923d9a7 add private scan queue pilot`; pushed with `9695afb add cost-safe public scanner decision`
**Cycle**: Started 2026-11-28 07:30; Finished 2026-11-28 09:11; Plan rounds 2; Change rounds 2; Owner steps 5/5

**Verification Status**: Verified - No Issues
**Pushed**: Yes (923d9a7)
**Deployed**: Yes (923d9a7)
**Status**: Done

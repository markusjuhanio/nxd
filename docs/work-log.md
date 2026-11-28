## [2026-11-28 12:06] [nxd] [main] scan pipeline core/scamwatch refactor

**Objective & Rationale**: roadmap item 6c first step — straighten the private scan pipeline into a small `core/scamwatch` area and store each scan's verdict once.

**Implementation Plan Summary**:
- Plan `.agents/plans/scan-pipeline-scamswatch.md` — approved by owner, not started.
- Split `core/checks/{scam-scan,scan-queue}.ts` into `core/scamwatch/{verdicts,scanner,intake,queue,reports}.ts`; commands, cron, budgets and `/var/lib/nxd-scan/` paths unchanged.
- Scan artifacts gain a stored `result` (outcome, verdict, reason, summary); `scan-reports` reads it, legacy artifacts keep the recompute fallback.

**Walkthrough Summary**:
- Split `core/checks/{scam-scan,scan-queue}.ts` into `core/scamwatch/{verdicts,scanner,intake,queue,reports}.ts` per the approved plan; commands, cron, budgets and runtime paths unchanged.
- Scan artifacts now store `result` (outcome, verdict, reason, summary) once at write time; `scan-reports` reads it and falls back to recompute for legacy artifacts; report objects gained an additive `reason` field.
- Three background workers did the KI doc paths, the core test move + stored-result tests, and the command test imports; main agent wrote the five modules, updated importers and ran checks.
- Fixed a pre-existing test broken by the earlier `free-for-teams` commit (`DEVIN_MODE=free` → `bogus` in the invalid-mode test).
- `npm run check` green first full run after eslint --fix import ordering (713/713); change review #1 no findings.
- Owner deployed `d24a20c`; `file-check accept` baseline saved; `check` all green incl. Jobs OK — owner-pasted output this session.
- Owner ran the three after-push checks on mini: `scan-domain nxd.fi` → `answer · host is whitelisted`; `scan-reports` lists 7 scans newest-first; `scan-reports latest` prints review + one `summary:` line; `scan-queue` shows budgets/rows, no secrets — owner-pasted output this session.

**Evidence**:
- Verified: plan approved by owner — owner confirmation this session.
- Verified: `check-plan.sh` prints `plan ok`; plan review 3 rounds, 0 findings left — `.agents/reports/plan-review-scan-pipeline-scamswatch.md` this session.
- Verified: `npm run check` passes — typecheck, lint, prettier, 713/713 tests — command output this session.
- Verified: change review #1 no findings — `.agents/reports/verification-findings.md` this session.
- Verified: stored-result tests pass — `readScanReport prefers a stored result over recomputation` and `recomputes verdict and summary for a legacy artifact without result` in `npm run check` output this session.

**Execution Rules**: no behavior change; no queue schema migration; commands/cron/links/runtime paths unchanged.

**Current Status / TODOs**:
- [x] Implement the `core/scamwatch/` split + stored scan result
- [x] Update importers, tests and KI docs
- [x] Local checks + change review
- [x] Commit/push; owner deploy + server verification

**Blockers**: None

**Files Modified**: `core/scamwatch/{verdicts,scanner,intake,queue,reports}.ts` (new), `core/checks/{scam-scan,scan-queue}.ts` (deleted), `commands/checks/scan-{domain,queue,reports,worker}.ts`, `core/runtime/context.ts`, `tests/core/scamwatch/{scanner,queue}.test.ts` (moved), `tests/commands/checks/scan-*.test.ts`, `docs/ki/{conventions.md,core/01-shared-core.md,server/04-operations-and-deploy.md,server/05-monitoring-and-cli.md,server/06-conventions.md}`, `docs/work-log.md` (this entry)
**Plan**: `.agents/plans/scan-pipeline-scamswatch.md` — approved, implemented, reviewed, verified
**Git Context**: `d24a20c move scan pipeline into core/scamwatch area`
**Cycle**: Started 2026-11-28 10:55; Finished 2026-11-28 12:06; Plan rounds 3; Change rounds 1; Owner steps 4/4

**Verification Status**: Verified - No Issues
**Pushed**: Yes (d24a20c)
**Deployed**: Yes (d24a20c)
**Status**: Done

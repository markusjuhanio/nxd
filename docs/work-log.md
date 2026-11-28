## [2026-11-28 10:55] [nxd] [main] scan pipeline core/scamwatch refactor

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
- [ ] Commit/push; owner deploy + server verification

**Blockers**: None

**Files Modified**: `core/scamwatch/{verdicts,scanner,intake,queue,reports}.ts` (new), `core/checks/{scam-scan,scan-queue}.ts` (deleted), `commands/checks/scan-{domain,queue,reports,worker}.ts`, `core/runtime/context.ts`, `tests/core/scamwatch/{scanner,queue}.test.ts` (moved), `tests/commands/checks/scan-*.test.ts`, `docs/ki/{conventions.md,core/01-shared-core.md,server/04-operations-and-deploy.md,server/05-monitoring-and-cli.md,server/06-conventions.md}`, `docs/work-log.md` (this entry)
**Plan**: `.agents/plans/scan-pipeline-scamswatch.md` — approved, implemented, reviewed
**Git Context**: None
**Cycle**: Started 2026-11-28 10:55; Finished -; Plan rounds 3; Change rounds 1; Owner steps 1/4

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-11-28 10:07] [nxd] [main] commands list redesign

**Objective & Rationale**: redesign the `commands` output — clearer logical sections, one line per command in `name · description` form like `devin -h`, using the `·` separator the other outputs use.

**Implementation Plan Summary**:
- No plan (Fast mode): rewrite `LIST` in `core/system/command-list.ts` + the golden literal in its test.
- Sections ACCOUNTS, USERS, PROFILES (rotate-*/update-* folded in, matching the KI command dictionary), DOMAIN RULES, CHECKS, DEBUG, SCAN, SYSTEM, HELP; alphabetical inside.
- `commands` lists itself under HELP; the legacy `sudo ` prefix on `backup` dropped (it self-elevates like every root command).

**Walkthrough Summary**:
- Rewrote the two files, `npm run check` green on the first full run (711/711), change review round 1 no findings.
- Owner deployed, `commands` on mini printed the new layout exactly, `check` all green.

**Evidence**:
- Verified: `npm run check` passes — typecheck, lint, prettier, 711/711 — command output this session.
- Verified: change review #1 no findings — `.agents/reports/verification-findings.md` this session.
- Verified: deployed — owner pasted `deployed 1b62c9e`; `commands` on mini printed the redesigned list verbatim; `check` `network OK · machine OK` — owner output this session.

**Execution Rules**: the golden literal in `tests/core/system/command-list.test.ts` pins `LIST` — they change together (Repo checklist).

**Current Status / TODOs**:
- [x] Redesign `LIST` and update the golden test
- [x] Local checks + change review
- [x] Commit/push; owner deploy + server verification

**Blockers**: None

**Files Modified**: `core/system/command-list.ts`, `tests/core/system/command-list.test.ts`, `docs/work-log.md` (this entry)
**Plan**: None
**Git Context**: `1b62c9e redesign commands list grouping and layout`
**Cycle**: Started 2026-11-28 09:55; Finished 2026-11-28 10:07; Plan rounds -; Change rounds 1; Owner steps 2/2

**Verification Status**: Verified - No Issues
**Pushed**: Yes (1b62c9e)
**Deployed**: Yes (1b62c9e)
**Status**: Done

## [2026-11-28 15:05] [nxd] [main] background discovery and reporting (roadmap 6b)

**Objective & Rationale**: roadmap item 6b — background candidate discovery for the private scam scanner (crt.sh CT + Traficom RSS) feeding the existing scan queue, plus owner-visible reporting.

**Implementation Plan Summary**:
- Plan `.agents/plans/background-discovery.md` — approved by owner.
- New `scan-discover` cron command (hourly, `23 * * * *`) → `core/scamwatch/discovery.ts` adapters → `submitBackgroundScan` into the `background` lane; `scan_discovery` seen/flag table + `source`/`reviewed_ms` columns in queue.sqlite.
- Reporting: `scan-queue` gains source lines, discovery block, REVIEW block and `review <host>`; `check` warns `scan-review` + `Scam review` row + `Discovery` last-run row.
- Owner decisions: ScanMalware and OpenPhish dropped; hourly interval; count-only check warning; Traficom unknown-brand article flags; Tori added to `SCAM_BRANDS`; CT query list derived from the brand table.

**Walkthrough Summary**:
- Implemented in self + worker chunks: core (verdicts/intake/queue/discovery/context), commands (scan-discover, scan-queue), check/jobs/command-list, server wiring (links + cron), docs (KI + Finnish manual), tests.
- Owner mid-task requests folded in: Tori brand (`tori.fi`), CT queries derived from `SCAM_BRANDS` with substring-cover filtering (16 queries), Traficom English feed question answered (Finnish feed kept).
- Change review round 1: 11 findings (6 medium, 5 low) — all fixed (fetch-attempt cap, multi-word brand matching, title sanitizing, usage-before-runJob, error conventions, Finnish sentences, command-list row, plan notes for owner deviations). Round 2: no findings.
- Post-deploy tweak (owner request): `scan-queue` newest rows are now one compact line per host (state · outcome · verdict · source · time, error text indented below); fast-review round 2 clean.
- Post-deploy tweaks round 2 (owner requests): source `-` → `manual` for owner-submitted scans; `Scam scan` row renamed `Scam review` (label field widened to 11 chars to keep the `·` column aligned); new `Discovery` row in `check` shows each source's last successful run age via `scanQueueStatus.discoveryRuns` (`scan_discovery` kind='source' rows). Change review round 1: 1 style finding (label overflow — fixed); round 2: no findings.

**Evidence**:
- Verified: `npm run check` green — typecheck + lint + prettier + 761 tests, 0 failures — command output this session.
- Verified: change review round 2 clean — `Change review #2: no findings` (subagent 1d8a79c4); report `.agents/reports/verification-findings.md`.
- Verified: plan Manual Verification steps are all "after push" — pending deploy.
- Unverified: live crt.sh/Traficom fetch behavior on the server — owner runs `sudo scan-discover` after deploy (plan step).

**Execution Rules**:
- Follow the plan file; owner docs (manual) in Finnish per conventions.md.

**Current Status / TODOs**:
- [x] implement plan steps 1–12
- [x] npm run check green
- [x] change review (code-reviewer) — round 2 clean
- [x] docs updates per plan
- [x] commit + push — 878730a
- [x] deploy to mini + owner manual verification — `deploy status` repo=deployed=878730a; scan-discover/scan-queue/check all OK, cron line installed

**Blockers**: None

**Files Modified**: core/scamwatch/{verdicts,intake,queue,discovery}.ts, core/runtime/context.ts, core/checks/check.ts, core/system/{jobs,command-list}.ts, commands/checks/{scan-discover,scan-queue,check-all}.ts, server/{links,cron/nxd}, tests (7 files), docs/ki (5 files), docs/manual (3 files)
**Plan**: .agents/plans/background-discovery.md
**Git Context**: 878730a add background discovery and reporting for scam scans; 3a6186e finalize; 0bdfbb1 compact scan-queue newest rows; 3b940e5 add discovery last-run row to check
**Cycle**: Started 2026-11-28 14:23; Finished 2026-11-28 15:17; Plan rounds 9; Change rounds 6; Owner steps 4/4

**Verification Status**: Verified - No Issues
**Pushed**: Yes (3b940e5)
**Deployed**: Yes (3b940e5 — owner `deploy` output: deployed 3b940e5, `check` shows `Discovery · ct 41m ago · traficom 33m ago`)
**Status**: Done

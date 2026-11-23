## [2026-11-23 14:03] [nxd] [main] roadmap 4d D1 — shared job-status record — plan approved, not started

Plan: `.agents/plans/2026-11-23-jobs-status.md` — approved by owner 2026-11-23 (2 plan-review rounds, clean); implementation starts in a new session. Design: one file per job under `/var/lib/admin-audit/jobs/` (`OK=`/`ERR=`/`MSG=` KEY= lines) written through `runJob` in new `core/system/jobs.ts`; `check` gains a `Jobs` row + `jobs` warn (never/stale/fail + derived `bundle` drift entry); `trim-stats` cron line gains `>> /var/log/trim-stats.log 2>&1`.

## [2026-11-23 13:25] [nxd] [main] P7 — drop profiles.path

- Task: roadmap 4d P7 — drop the dead `profiles.path` column like `ecs` (W15 option b). Plan `.agents/plans/2026-11-23-profiles-path-drop.md` — approved, implemented, deleted at finalize.
- Files: `core/store/db.ts` (column out of `ProfileRow`/schema/SELECTs/INSERTs; drop-on-open now loops `['ecs','path']`), `core/profiles/lifecycle.ts` (`pathToken` gone), stale comments (`mobileconfig.ts`, `status-page.ts`, `add-profile.ts`); 10 test files' fixtures + migration test covers `path`; KIs, `02-reference.md`, roadmap P7.
- Verify: `npm run check` green (typecheck, lint, format, 585 tests). Change review: 2 rounds, round 2 no findings; round-1 medium fixed (FK test INSERT still carried `path` in SQL text), round-1 low deferred (roadmap commit hash added at finalize).
- Status: **done** — pushed `d6cb934`; owner deployed on mini (`deploy` → `repo: d6cb934 · deployed: d6cb934`, `file-check accept` baseline saved, `check` all OK, `pragma_table_info` shows no `path`/`ecs` — owner output this session). Roadmap P7 marked done.

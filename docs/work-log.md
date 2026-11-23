## [2026-11-23 14:41] [nxd] [main] roadmap 4d D1 — shared job-status record

- Task: roadmap 4d D1 — one mechanism every named cron job reports through + one `check` `Jobs` row. Plan `.agents/plans/2026-11-23-jobs-status.md` — approved, implemented; plan file kept until owner tests pass.
- Files: `core/system/jobs.ts` [new] (`runJob` writer + `jobsStatus` reader + `EXPECTED` stale table), `core/checks/check.ts` (`CheckData.jobs` + `jobs` warn), `commands/checks/check-all.ts` (`Jobs` row last in UPKEEP), the four command mains wrapped (`safesearch-update`, `lists-update`, `public-stats`, `trim-stats` — last two now async), `server/cron/nxd` (trim-stats `>> /var/log/trim-stats.log 2>&1`); new `tests/core/system/jobs.test.ts` + 6 test files; KIs + `02-reference.md`/`03-troubleshooting.md` (Finnish), roadmap D1 done. Deviation: the trim-stats command test lives at `tests/core/system/trim-stats.test.ts`.
- Verify: `npm run check` green (typecheck, lint, format, 592 tests). Change review: 2 rounds, round 2 no findings; round-1 low fixed (KI-SERVER-04 retention row implied `jobs/` rotates — marked "overwritten each run, not rotated").
- Status: in progress — implemented, not committed; next: commit + push, then the 13 `after push` owner steps on mini (plan "Test it yourself"), `deploy` + `file-check accept` first.

## [2026-11-23 13:25] [nxd] [main] P7 — drop profiles.path

- Task: roadmap 4d P7 — drop the dead `profiles.path` column like `ecs` (W15 option b). Plan `.agents/plans/2026-11-23-profiles-path-drop.md` — approved, implemented, deleted at finalize.
- Files: `core/store/db.ts` (column out of `ProfileRow`/schema/SELECTs/INSERTs; drop-on-open now loops `['ecs','path']`), `core/profiles/lifecycle.ts` (`pathToken` gone), stale comments (`mobileconfig.ts`, `status-page.ts`, `add-profile.ts`); 10 test files' fixtures + migration test covers `path`; KIs, `02-reference.md`, roadmap P7.
- Verify: `npm run check` green (typecheck, lint, format, 585 tests). Change review: 2 rounds, round 2 no findings; round-1 medium fixed (FK test INSERT still carried `path` in SQL text), round-1 low deferred (roadmap commit hash added at finalize).
- Status: **done** — pushed `d6cb934`; owner deployed on mini (`deploy` → `repo: d6cb934 · deployed: d6cb934`, `file-check accept` baseline saved, `check` all OK, `pragma_table_info` shows no `path`/`ecs` — owner output this session). Roadmap P7 marked done.

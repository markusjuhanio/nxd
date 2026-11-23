## [2026-11-23 15:26] [nxd] [main] roadmap 4d D2 — safesearch to store table

- Task: roadmap 4d D2 — `safesearch-update` writes the resolved SafeSearch addresses to a new `safesearch` store table; `bundle-build`/`why` read it; `safesearch.lua` + render/parse out.
- Plan: `.agents/plans/2026-11-23-safesearch-store.md` — approved, not started. Complexity 5/10; plan review 2 rounds, round 2 no findings (`.agents/reports/plan-review-safesearch-store.md`).
- Status: **approved, not started** — next session implements from the plan.

## [2026-11-23 14:58] [nxd] [main] roadmap 4d D1 — shared job-status record

- Task: roadmap 4d D1 — one mechanism every named cron job reports through + one `check` `Jobs` row. Plan `.agents/plans/2026-11-23-jobs-status.md` — approved, implemented, deleted at finalize.
- Files: `core/system/jobs.ts` [new] (`runJob` writer + `jobsStatus` reader + `EXPECTED` stale table), `core/checks/check.ts` (`CheckData.jobs` + `jobs` warn), `commands/checks/check-all.ts` (`Jobs` row last in UPKEEP), the four command mains wrapped (`safesearch-update`, `lists-update`, `public-stats`, `trim-stats` — last two now async), `server/cron/nxd` (trim-stats `>> /var/log/trim-stats.log 2>&1`); new `tests/core/system/jobs.test.ts` + 6 test files; KIs + `02-reference.md`/`03-troubleshooting.md` (Finnish), roadmap D1 done.
- Verify: `npm run check` green (typecheck, lint, format, 592 tests). Change review: 2 rounds, round 2 no findings; round-1 low fixed (KI-SERVER-04 retention row implied `jobs/` rotates). Owner server tests 13/13 on mini: `deploy` → `cdd3e46`, `file-check accept`, cron redirect verified, all four jobs wrote `OK=`; `check` showed `Jobs · fail lists-update` + `jobs` warn on a real upstream rejection — the live fail path (exit 1 proven via `MSG=exit 1`; `echo $?` showed 0, a command ran in between; step 13 needed `sudo cat`, admin-audit dir is root-only). Deviations: trim-stats command test lives at `tests/core/system/trim-stats.test.ts`; step 13 `cat` needs `sudo`.
- Status: **done** — pushed `cdd3e46`; owner deployed on mini (`deployed cdd3e46`, `check` output pasted this session). Roadmap D1 marked done.

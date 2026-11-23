## [2026-11-23 18:05] [nxd] [main] roadmap 4d D3 — exit 1 everywhere

- Task: roadmap 4d D3 — every non-zero exit through `runMain` (`NxdError` after the per-row lines); `backup` 2 → 1, `restore-test` usage 2 → 1.
- Plan: `.agents/plans/2026-11-23-exit-1-everywhere.md` — approved, implemented as written, no deviations, deleted at finalize. Complexity 4/10; plan review 2 rounds, round 2 no findings (`.agents/reports/plan-review-exit-1-everywhere-r2.md`).
- Files: `commands/system/{backup,file-check,lists-update,restore-test,update-caddy}.ts` + `commands/users/{del-user,update-all-profiles}.ts` (failure `return`s → `throw NxdError`), 6 pinned tests, `docs/ki/conventions.md` (the exit rule), `docs/ki/server/06-conventions.md`.
- Verify: `npm run check` green (typecheck, lint, format, 594 tests); Mac `restore-test` bare → usage + exit 1. Change review: 1 round, no findings (`.agents/reports/verify-exit-1-everywhere-r1.md`). Owner server tests 1–6 on mini: `deploy` → `deployed 10aa6da`, `file-check accept` 309 entries, `file-check` → `Files · OK`, `lists-update` → `lists: 14/14 ok` + `bundle: v79` + exit 0, `check` all OK (`Jobs · OK`).
- Status: **done** — pushed `10aa6da`; owner deployed on mini (`deployed 10aa6da`), steps 1–6 passed. Roadmap D3 marked done.

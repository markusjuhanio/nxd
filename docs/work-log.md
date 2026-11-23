## [2026-11-23 17:03] [nxd] [main] roadmap 4d D4 — deploy pending actions

- Task: roadmap 4d D4 — record a failed post-copy action in `server/deploy.ts` as pending (`/var/lib/nxd-deploy/pending`); the next `deploy` reruns it + the links step instead of "in sync" (W22).
- Plan: `.agents/plans/2026-11-23-deploy-pending-actions.md` — approved, implemented as written, no deviations, deleted at finalize. Complexity 4/10; plan review 3 rounds, round 3 no findings (`.agents/reports/plan-review-deploy-pending-actions-r3.md`).
- Files: `server/deploy.ts` (pending write/read/merge/delete, `existsSync` gate, status listing, try/catch note, apt message), `tests/server/deploy.test.ts` (6 pending cases: rerun+links, merge/dedupe, status listing, empty file, stray dir, apt/ufw updates), `docs/ki/server/04`+`05`, `docs/ki/conventions.md` (Repo checklist line), `docs/manual/01`+`02` (Finnish).
- Verify: `npm run check` green (typecheck, lint, format, 594 tests). Change review: 3 rounds — r1 found the empty-`pending` hole (in-sync counted lines, not presence → links-step loss after a mid-links stop), r2 the unreadable-`pending` variant (a directory → `readIfExists` null → in-sync; now gated on `existsSync`); r3 no findings. Owner server tests 6/6 on mini: `deploy` → `ba933e5`, a hand-made `restart:cron` pending listed by `deploy status` (+ `links`), rerun silently and the file deleted, `file-check accept` 309 entries, `check` all OK (`fetch 14/15` + `fail lists-update` = the CTI task's leftovers).
- Status: **done** — pushed `ba933e5`; owner deployed on mini (`deployed ba933e5`), steps 1–6 passed. Roadmap D4 marked done.

## [2026-11-23 16:16] [nxd] [main] remove DNSBunker CTI feed

- Task: drop the xRuffKez/DNSBunker CTI threat feed from `LIST_SOURCES` (15 → 14 lists); code, test, README, KI-02 §4, shared-core count, `02-reference.md` rows and the public page texts updated to match.
- Plan: `.agents/plans/2026-11-23-drop-cti-feed.md` — approved, implemented as written, no deviations.
- Files: `core/lists/sources.ts`, `tests/core/lists/sources.test.ts`, `README.md`, `docs/ki/server/02-profiles-and-filtering.md`, `docs/ki/core/01-shared-core.md`, `docs/manual/02-reference.md`, `server/public/public-page.template.html`.
- Verify: `npm run check` green (typecheck, lint, format, 589 tests). Change review: 1 round, no findings. Owner server tests: step 1 `deploy` → `deployed 190364b` passed (`check` then showed `fetch 14/15` — table not yet synced); steps 2–4 (`lists-update` → `lists: 14/14 ok`, `build-public-page`, `check` → `Lists … fetch 14/14`) pending — owner runs them later.
- Status: **in progress** — pushed `190364b`, deployed on mini; owner server tests 2–4 pending.
- [ ] owner server tests 2–4 on mini: `lists-update` → `lists: 14/14 ok`, `build-public-page`, `check` → `Lists … fetch 14/14`

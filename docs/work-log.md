## [2026-11-23 17:03] [nxd] [main] roadmap 4d D4 — deploy pending actions

- Task: roadmap 4d D4 — record a failed post-copy action in `server/deploy.ts` as pending (`/var/lib/nxd-deploy/pending`); the next `deploy` reruns it + the links step instead of "in sync" (W22).
- Plan: `.agents/plans/2026-11-23-deploy-pending-actions.md` — approved, implemented as written, no deviations. Complexity 4/10; plan review 3 rounds, round 3 no findings (`.agents/reports/plan-review-deploy-pending-actions-r3.md`).
- Files: `server/deploy.ts` (pending write/read/merge/delete, `existsSync` gate, status listing, try/catch note, apt message), `tests/server/deploy.test.ts` (6 pending cases: rerun+links, merge/dedupe, status listing, empty file, stray dir, apt/ufw updates), `docs/ki/server/04`+`05`, `docs/ki/conventions.md` (Repo checklist line), `docs/manual/01`+`02` (Finnish).
- Verify: `npm run check` green (typecheck, lint, format, 594 tests). Change review: 3 rounds — r1 found the empty-`pending` hole (in-sync counted lines, not presence → links-step loss after a mid-links stop), r2 the unreadable-`pending` variant (a directory → `readIfExists` null → in-sync; now gated on `existsSync`); r3 no findings. Pushed: no. Deployed: no.
- Status: **implemented** — commit + owner `after push` steps 1–6 on mini pending.

## [2026-11-23 16:16] [nxd] [main] remove DNSBunker CTI feed

- Task: drop the xRuffKez/DNSBunker CTI threat feed from `LIST_SOURCES` (15 → 14 lists); code, test, README, KI-02 §4, shared-core count, `02-reference.md` rows and the public page texts updated to match.
- Plan: `.agents/plans/2026-11-23-drop-cti-feed.md` — approved, implemented as written, no deviations.
- Files: `core/lists/sources.ts`, `tests/core/lists/sources.test.ts`, `README.md`, `docs/ki/server/02-profiles-and-filtering.md`, `docs/ki/core/01-shared-core.md`, `docs/manual/02-reference.md`, `server/public/public-page.template.html`.
- Verify: `npm run check` green (typecheck, lint, format, 589 tests). Change review: 1 round, no findings. Owner server tests: step 1 `deploy` → `deployed 190364b` passed (`check` then showed `fetch 14/15` — table not yet synced); steps 2–4 (`lists-update` → `lists: 14/14 ok`, `build-public-page`, `check` → `Lists … fetch 14/14`) pending — owner runs them later.
- Status: **in progress** — pushed `190364b`, deployed on mini; owner server tests 2–4 pending.

## [2026-11-23 15:45] [nxd] [main] roadmap 4d D2 — safesearch to store table

- Task: roadmap 4d D2 — `safesearch-update` writes the resolved SafeSearch addresses to a new `safesearch` store table; `bundle-build`/`why` read it; `safesearch.lua` + render/parse out.
- Plan: `.agents/plans/2026-11-23-safesearch-store.md` — approved, implemented, deleted at finalize. Complexity 5/10; plan review 2 rounds, round 2 no findings (`.agents/reports/plan-review-safesearch-store.md`).
- Files: `core/store/db.ts` [new `safesearch` table + `SafesearchRow` + `listSafesearchRows`/`replaceSafesearchRows`], `core/store/publish.ts` (`configCdbEntries(db)` reads the table; `publishConfigCdb` out), `core/system/safesearch.ts` (missing-store `not-found` guard + `writeStore` write, compare via `readStore`), `core/dnsdist/safesearch.ts` (render/parse pair out), `core/checks/domain.ts` (kids check matches stored addresses), `core/checks/files.ts` (stale comment out), `core/system/restore.ts` (`safesearch.lua` need-file out, `safesearch` into `STORE_TABLES`), `core/runtime/context.ts` (`safesearchLua` out), `commands/system/safesearch-update.ts` (`updated`/`no change`); `tests/helpers.ts` + 12 test files; KIs + `01-manual.md`/`02-reference.md`/`04-incident.md`/`05-recovery.md`/`06-technologies.md` (Finnish).
- Verify: `npm run check` green (typecheck, lint, format, 589 tests). Change review: 1 round, no findings. Deviations: `tests/core/system/restore.test.ts` also updated (plan's test list missed it); docs gained `safesearch` rows in the storage/backup lists. Owner server tests 8/8 on mini: `deploy` → `2c7763b`, `safesearch-update` printed `updated` (exit 0), table holds the four targets with addresses, old file removed, `file-check accept` 309 entries, `check` all OK (`Jobs` shows only the pre-existing `fail lists-update`, `Bundle` v76), SafeSearch forced on a kids-profile Google search.
- Status: **done** — pushed `2c7763b`; owner deployed on mini (`deployed 2c7763b`, all 8 test steps passed). Roadmap D2 marked done.

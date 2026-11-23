## [2026-11-23 13:25] [nxd] [main] P7 — drop profiles.path

- Task: roadmap 4d P7 — drop the dead `profiles.path` column like `ecs` (W15 option b). Plan `.agents/plans/2026-11-23-profiles-path-drop.md` — approved, implemented.
- Files: `core/store/db.ts` (column out of `ProfileRow`/schema/SELECTs/INSERTs; drop-on-open now loops `['ecs','path']`), `core/profiles/lifecycle.ts` (`pathToken` gone), stale comments (`mobileconfig.ts`, `status-page.ts`, `add-profile.ts`); 10 test files' fixtures + migration test covers `path`; KIs, `02-reference.md`, roadmap P7.
- Verify: `npm run check` green (typecheck, lint, format, 585 tests). Change review: 2 rounds, round 2 no findings; round-1 medium fixed (FK test INSERT still carried `path` in SQL text), round-1 low deferred (roadmap commit hash added at finalize).
- Status: implemented — commit pending; owner server tests run after push.

## [2026-11-23 12:12] [nxd] [main] P2 — concept names for core/system

- Task: roadmap 4d P2 — rename the 14 command-named `core/system/` modules + `core/checks/{why,inspect}.ts`, move publishers to `core/store/publish.ts` and helpers out of `probes.ts`. Plan `.agents/plans/2026-11-23-system-concept-names.md` — approved, implemented, deleted at finalize.
- Files: `why.ts`→`domain.ts`, `inspect.ts`→`profile.ts`, `backup`→`backups`, `commands`→`command-list`, `live`→`events`, `ovh-dyn`→`dyndns`, `restore-test`→`restore`, `safesearch-update`→`safesearch`, `public-stats`→`status-stats`, `update-caddy`→`caddy` (+caddy log helpers), `update-check`→`updates` (+`updatesStatus`), `lists-update`→`lists/fetch`; `build-public-page`+`public-page`→`status-page`; `bundle-build`→`store/publish`; `sync-dnsdist-cert`→`dnsdist/dnsdist`; `probes` helpers→`dnsdist/{certs,doh}` + `runtime/fsx mtimeSec`. Commands/deployed paths unchanged.
- Verify: `npm run check` green (typecheck, lint, format, 585 tests). Change review: 3 rounds, round 3 no findings; round-1/2 low findings fixed (KI stale names, `caddyEntry`/`backup.ts` cites, `fetch.ts` import style, comment/header stale names).
- Status: **done** — pushed `7d642d6`; owner deployed on mini (`deploy` → `repo: 7d642d6 · deployed: 7d642d6`, `file-check accept` baseline saved, `check` all OK — owner output this session). Roadmap P2 marked done.

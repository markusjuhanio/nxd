## [2026-11-23 12:12] [nxd] [main] P2 — concept names for core/system

- Task: roadmap 4d P2 — rename the 14 command-named `core/system/` modules + `core/checks/{why,inspect}.ts`, move publishers to `core/store/publish.ts` and helpers out of `probes.ts`. Plan `.agents/plans/2026-11-23-system-concept-names.md` — approved, implemented, deleted at finalize.
- Files: `why.ts`→`domain.ts`, `inspect.ts`→`profile.ts`, `backup`→`backups`, `commands`→`command-list`, `live`→`events`, `ovh-dyn`→`dyndns`, `restore-test`→`restore`, `safesearch-update`→`safesearch`, `public-stats`→`status-stats`, `update-caddy`→`caddy` (+caddy log helpers), `update-check`→`updates` (+`updatesStatus`), `lists-update`→`lists/fetch`; `build-public-page`+`public-page`→`status-page`; `bundle-build`→`store/publish`; `sync-dnsdist-cert`→`dnsdist/dnsdist`; `probes` helpers→`dnsdist/{certs,doh}` + `runtime/fsx mtimeSec`. Commands/deployed paths unchanged.
- Verify: `npm run check` green (typecheck, lint, format, 585 tests). Change review: 3 rounds, round 3 no findings; round-1/2 low findings fixed (KI stale names, `caddyEntry`/`backup.ts` cites, `fetch.ts` import style, comment/header stale names).
- Status: **done** — pushed `7d642d6`; owner deployed on mini (`deploy` → `repo: 7d642d6 · deployed: 7d642d6`, `file-check accept` baseline saved, `check` all OK — owner output this session). Roadmap P2 marked done.

## [2026-11-23 11:51] [nxd] [main] P6 — server config

- Task: roadmap 4d P6 — rename `server/unbound/pi-hole.conf` → `resolver.conf`, commit the dnsdist apt key + manifest row, drop the dead `dnsproxy` backup exclude. Plan `.agents/plans/2026-11-23-p6-server-config.md` — approved (Size: small), implemented.
- Files: `server/unbound/resolver.conf` (renamed in `735aedc`, guide comments trimmed here), `server/apt/dnsdist-21-pub.asc` (new, fingerprint verified `9FAAA5577E8FCF62093D036C1B0C6205FD380FBB`), `server/manifest` (rename row + key row), `core/system/backups.ts` (`EXCLUDES` removed), `tests/core/system/backups.test.ts`, docs (`01-architecture`, `04-operations`, `conventions.md` checklist, `01-manual`, `05-recovery`).
- Verify: `npm run check` green (typecheck, lint, format, 585 tests); `unbound-checkconf` not available locally — deploy validates. Change review: 2 rounds, round 2 no findings; round-1 low finding fixed (`prefer-ip6: no` restored).
- Status: reviewed, checks green — not committed.

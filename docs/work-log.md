## [2026-11-23 12:12] [nxd] [main] P2 — concept names for core/system

- Task: roadmap 4d P2 — rename the 14 command-named `core/system/` modules + `core/checks/{why,inspect}.ts`, move publishers to `core/store/publish.ts` and helpers out of `probes.ts`. Plan `.agents/plans/2026-11-23-system-concept-names.md` — approved, implemented.
- Files: `why.ts`→`domain.ts`, `inspect.ts`→`profile.ts`, `backup`→`backups`, `commands`→`command-list`, `live`→`events`, `ovh-dyn`→`dyndns`, `restore-test`→`restore`, `safesearch-update`→`safesearch`, `public-stats`→`status-stats`, `update-caddy`→`caddy` (+caddy log helpers), `update-check`→`updates` (+`updatesStatus`), `lists-update`→`lists/fetch`; `build-public-page`+`public-page`→`status-page`; `bundle-build`→`store/publish`; `sync-dnsdist-cert`→`dnsdist/dnsdist`; `probes` helpers→`dnsdist/{certs,doh}` + `runtime/fsx mtimeSec`. Commands/deployed paths unchanged.
- Verify: `npm run check` green (typecheck, lint, format, 585 tests). Change review: 3 rounds, round 3 no findings (`.agents/reports/verification-findings.md`); round-1/2 low findings fixed (KI stale names, `caddyEntry`/`backup.ts` cites, `fetch.ts` import style, comment/header stale names).
- Status: reviewed, checks green — not committed, not pushed.

## [2026-11-23 11:51] [nxd] [main] P6 — server config

- Task: roadmap 4d P6 — rename `server/unbound/pi-hole.conf` → `resolver.conf`, commit the dnsdist apt key + manifest row, drop the dead `dnsproxy` backup exclude. Plan `.agents/plans/2026-11-23-p6-server-config.md` — approved (Size: small), not started.

## [2026-11-23 11:21] [nxd] [main] Move server/lists → core/lists/custom

**Objective & Rationale**: the `server/lists/` name suggested it held all blocklists; it holds only the repo-owned ones — moved next to the list code as `core/lists/custom/`.

**Plan**: `.agents/plans/2026-11-23-custom-lists-rename.md` — approved (Size: small), deleted at finalize.

**Implementation Plan Summary**:
- `git mv` the four `nxd-*.txt` files; `server/manifest` row, `deploy.ts` list-check path + error text, tests and code comments follow; docs updated.

**Walkthrough Summary**:
- Fixture fix during implementation: the `server/lists` mkdir also created `repo/server/` for `config.env` — added an explicit `repo/server` mkdir.
- `npm run check` green (583 tests); change review round 1: no findings.

**Evidence**:
- Verified: `grep -rn "server/lists"` clean outside history/scratch; `npm run check` pass — command output this session.
- Verified: commit `0e47fa6` pushed, `git status -sb` clean — command output this session.

**Current Status / TODOs**:
- [x] all done

**Blockers**: None

**Files Modified**: `core/lists/custom/nxd-*.txt` (moved), `server/manifest`, `server/deploy.ts`, `tests/server/deploy.test.ts`, `core/lists/{sources,whitelist}.ts`, `core/system/lists-update.ts`, `docs/ki/{conventions,server/02-profiles-and-filtering}.md`, `docs/manual/02-reference.md`, `docs/work-log.md`

**Git Context**: `0e47fa6` move custom lists from server/lists to core/lists/custom

**Verification Status**: Verified - No Issues
**Pushed**: Yes (0e47fa6)
**Deployed**: No — takes effect on the next server `deploy` run
**Status**: Done

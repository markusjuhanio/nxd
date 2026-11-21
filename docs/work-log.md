## [2026-11-22 00:21] [nxd] [main] roadmap 2b stage C2-3 Pi-hole ops cleanup — implemented, owner-verified on mini

**Objective & Rationale**: Roadmap 2b stage C2-3 — remove the last Pi-hole operational paths so the package can be uninstalled on `mini`. Plan `.agents/plans/2026-11-21-c2-3-ops-cleanup.md` — approved 2026-11-21.

**Implementation Plan Summary**:
- `core/checks/gravity.ts` + its test deleted; the `Lists` row is now sourced from the SQLite `lists` table (`listsStatus`/`listsRowText` in `core/checks/lists.ts`: failed on `last_error`, stale on missing/`0`/ >12 h `last_ok`, age = oldest positive `last_ok`, `unknown`/`0.0M domains · fetch 0/0` for an empty table).
- Teleporter export/marker/`TELEPORTER=` parsing removed from `backup-infra`/`backup-disk`/`status`/`restore-test` (old status files tolerated); `update-check` is Caddy-only; `CHECK_SERVICES` = caddy/dnsdist/unbound.
- Deploy drops the `gravity`/`pihole-config` post-actions and the `server/pihole/settings` validator; `server/pihole/settings` + manifest row, `bin.pihole`/`bin.piholeFtl`, `gravityDb`/`piholeVersions` and the `/etc/logrotate.d/pihole` watch removed.
- KIs + all six Finnish manuals updated; historical Pi-hole mentions kept where marked as history.

**Walkthrough Summary**:
- Implemented code, tests and docs; `npm run check` green (557 tests) after lint/format fixes.
- restore-test consumer count adjusted 22 → 21 (one fewer required item after teleporter/pihole removal).
- verify-changes: round 1 → 4 findings (1 medium: Admin Protection row wrongly claimed Caddy ports are LAN-only; 3 low: stale Pi-hole/EUPL + anonymous-mode text in `02-reference.md`, TV BINDS binding in `03-troubleshooting.md`, `unzip` in restore-test PATH claims) — all fixed; round 2 clean.

**Evidence**:
- Verified: `npm run check` (tsc + eslint + prettier + 557 tests) green on the final tree — command output this session.
- Verified: verify-changes round 2 clean (`.agents/reports/verification-findings.md`).
- Verified: grep audit — remaining `pihole`/`gravity`/`teleporter` hits are historical comments, decision docs, `pi.hole` local names, `server/unbound/pi-hole.conf` filename — command output this session.
- Verified: owner mini run — `deploy` → `deployed 8139900` (gravity.ts removed, no pihole actions), `file-check accept` 315 entries, `check` green (`Services OK (3/3)`, `Lists · 0h ago · 4.3M domains · fetch 15/15`, `Updates · none`), `apt purge` removed `pihole-meta` (+ autoremove `lshw`/`unzip`), residual dirs removed, second `file-check` showed only the two expected removals (`/opt/nxd/dns/pihole/settings`, `/usr/local/bin/pihole`), `file-check accept` 313 entries, final `check` `network OK · machine OK` — owner output pasted this session.
- Verified: plan "Test it yourself" steps 3–8 — owner mini run: `details` (Lists row healthy, no teleporter suffixes), `sudo lists-update`, `sudo backup-infra` (`backup: /home/markus/infra-backup-2026-11-22.tgz.gpg`, exit 0, no teleporter warning), residual `rm` paths, `systemctl daemon-reload` — owner confirmed done this session.

**Execution Rules**: Stage C is marked done in `docs/plans/roadmap.md` (C1 + C2-1/2/3 all carry done marks).

**Current Status / TODOs**:
- [x] Implementation + tests (557) + KIs + Finnish owner docs per plan docs list
- [x] verify-changes clean (round 2, after 4 findings fixed in round 1)
- [x] Commit `8139900` `remove the pihole ops paths` pushed to `origin/main`
- [x] Owner: `deploy` → `check` green (`Services OK (3/3)`) → Pi-hole purge + residual cleanup → re-check all OK
- [x] Owner: plan test steps `details`, `lists-update`, `backup-infra`, residual `rm` paths, `daemon-reload`

**Blockers**: None

**Files Modified**: ~57 paths — `core/`, `commands/`, `server/` (deploy.ts, manifest, dnsdist.conf, public-page.template.html, `server/pihole/settings` deleted), `tests/`, `docs/ki/`, `docs/manual/{01–06}`, `docs/plans/{api-v1,legal-checklist}.md`
**Plan**: `.agents/plans/2026-11-21-c2-3-ops-cleanup.md`
**Git Context**: `8139900` `remove the pihole ops paths` pushed to `origin/main`

**Verification Status**: Verified - No Issues (verify-changes round 2 clean; round 1's 4 findings fixed)
**Pushed**: Yes (`8139900`)
**Deployed**: `8139900` on mini (owner-verified: deploy, green `check`, Pi-hole purged, final `check` all OK)
**Status**: Done

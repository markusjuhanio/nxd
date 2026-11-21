## [2026-11-22 00:11] [nxd] [main] roadmap 2b stage C2-3 Pi-hole ops cleanup — implemented, owner deploy + uninstall pending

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
- Unverified: deploy + green `check` on `mini`, then the Pi-hole purge — owner steps only, cannot run locally.

**Execution Rules**: Do not mark stage C complete until the owner deploys and confirms `check` green, then purges Pi-hole (`sudo apt purge -y $(dpkg -l | awk '/pi[-.]?hole/ {print $2}')`) and removes the residual dirs per the plan. No commit yet — message needs owner approval.

**Current Status / TODOs**:
- [x] Implementation + tests (557) + KIs + Finnish owner docs per plan docs list
- [x] verify-changes clean (round 2, after 4 findings fixed in round 1)
- [ ] Commit + push (message needs owner approval)
- [ ] Owner: `deploy` → `check` green (`Services OK (3/3)`) → Pi-hole purge + residual cleanup → re-check

**Blockers**: None

**Files Modified**: ~57 paths — `core/`, `commands/`, `server/` (deploy.ts, manifest, dnsdist.conf, public-page.template.html, `server/pihole/settings` deleted), `tests/`, `docs/ki/`, `docs/manual/{01–06}`, `docs/plans/{api-v1,legal-checklist}.md`
**Plan**: `.agents/plans/2026-11-21-c2-3-ops-cleanup.md`
**Git Context**: uncommitted working tree on `main` (base `ac605af`)

**Verification Status**: Verified - No Issues (verify-changes round 2 clean; round 1's 4 findings fixed)
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-11-21 22:38] [nxd] [main] roadmap 2b stage C2-2 ECS + generated .lua machinery out — implemented

**Objective & Rationale**: Roadmap 2b stage C2-2 — the last shadow-run layer out: the ECS addressing scheme and the generated `.lua` data files (`users.lua`, `limits.lua`, `debug.lua`) with their render/parse/publish/lua-drift machinery, plus the `data-import` command. SQLite stays the only authority, the CDB bundle the only publish path. Plan `.agents/plans/2026-11-21-c2-2-ecs-and-lua-out.md` — approved 2026-11-21 (plan review: 7 findings round 1 fixed, round 2 clean).

**Implementation Plan Summary**:
- `profiles.ecs` dropped from `STORE_SCHEMA` + one-way `openStore` migration (`pragma_table_info` → `ALTER TABLE … DROP COLUMN`); ECS out of models/commands; `users.cdb` record byte 3 becomes reserved-zero (wire format unchanged — `parseRec` never read it).
- `core/store/{render,import}.ts`, `core/pure/model.ts`, `commands/system/data-import.ts` deleted; `writeStore` is commit → audit → `publishUsersConfigCdb` only (no `files` option); `installAs`/`atomicRewrite`/`compareVersion`/`parseEcsAddress`/`renderLimitsLua`/`renderDebugLua` gone.
- `check`/`details`/`live` read `storeProfiles` rows directly; `snapshot()` `! -path` exclusions and the `lua-drift` warn out; `safesearch.lua` stays (feeds `config.cdb` `safe/` keys).
- Tests converted from Lua fixtures to `StoreRows` (`fixtureRows`/`seedStore`/`LIFE_PROFILES`); KIs + Finnish owner docs updated; C2-3 Pi-hole ops leftovers untouched.

**Walkthrough Summary**:
- Implemented code + tests + docs; `npm run check` green (570 tests) after lint/format passes.
- ECS-specific add-profile cases (address allocation, out-of-users/addresses) dropped — no allocation remains; remaining tests assert store rows directly.
- verify-changes: 6 rounds, 22 low findings fixed (missing byte-3 assertion, stale `.lua`/profile-number/ECS/`files: []` claims in KI + Finnish docs, padRight trailing spaces, non-verbatim migration DDL, Finnish grammar, dead `! -path` helper). Round 6 clean.
- `server/links` changed only by the `data-import` line removal.

**Evidence**:
- Verified: `npm run check` (tsc + eslint + prettier + 570 tests) green on the final tree — command output this session.
- Verified: `openStore` drops legacy `profiles.ecs` (`core/store/db.ts` `pragma_table_info` + `ALTER TABLE`); migration test builds the verbatim pre-C2-2 DDL and asserts rows survive — file read + test.
- Verified: `encodeUserRecord` writes `out[3] = 0`; `encoded[3] === 0` pinned in `tests/core/cdb/records.test.ts` — file read + test.
- Verified: verify-changes round 6 clean (`.agents/reports/verification-findings.md`).
- Verified: owner mini run — `deploy` → `deployed 2a9d054` (data-import link + 4 deleted files removed), `file-check accept` (320 entries), `check` flags only `services` (pihole-FTL DOWN, expected until C2-3); DoH/DoT/DNS/DNSSEC OK, 8 profiles listed from the store, Bundle v27.
- Verified: owner mini run of all 11 plan "Test it yourself" steps — `commands`/`data-import` gone, `show-users`/`show-user`/`show-profile`/`add-profile` ECS-free, `inspect` has no `profile no`, `del-profile` prompt clean, stale `.lua` removed (`data/` = `safesearch.lua` + `profiles/` + `pihole-api.pass` C2-3 leftover), `file-check accept` 317 entries, `check` clean of `lua-drift`/`files` — `Bundle` v29 (add/del-profile republished live).

**Execution Rules**: C2-3 (Pi-hole ops cleanup + owner uninstall) is out of scope — `checks/gravity.ts`, teleporter/backup/deploy Pi-hole paths, manifest entries stay. Rollback = `deploy` of the previous commit. No commit yet — message needs owner approval.

**Current Status / TODOs**:
- [x] Implementation + tests (570) + KIs + Finnish owner docs per plan docs list
- [x] verify-changes clean (6 rounds; 22 low findings fixed)
- [x] Commit `2a9d054` pushed to `origin/main`
- [x] Deployed `2a9d054` to mini — deploy + file-check + check pass
- [x] Owner ran all 11 plan "Test it yourself" steps — pass

**Blockers**: None

**Files Modified**: ~110 files under `core/`, `commands/`, `server/links`, `tests/`, `docs/ki/`, `docs/manual/{01–06}`; deleted `commands/system/data-import.ts`, `core/pure/model.ts`, `core/store/{import,render}.ts` + their test files
**Plan**: `.agents/plans/2026-11-21-c2-2-ecs-and-lua-out.md`
**Git Context**: `2a9d054` `remove the ecs scheme and generated lua pipeline` + `631042a` `record c2-2 push in work-log` pushed to `origin/main`

**Verification Status**: Verified - No Issues (verify-changes round 6 clean after 22 low findings fixed over rounds 1–5)
**Pushed**: Yes (`631042a`)
**Deployed**: `2a9d054` on mini
**Status**: Done — C2-2 live and owner-verified on mini; C2-3 (Pi-hole ops cleanup + owner uninstall) remains

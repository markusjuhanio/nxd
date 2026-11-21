## [2026-11-21 23:33] [nxd] [main] roadmap 2b stage C2-3 Pi-hole ops cleanup — plan approved, not started

Plan: `.agents/plans/2026-11-21-c2-3-ops-cleanup.md` — approved by owner 2026-11-21 (3 plan-review rounds, clean); implementation starts in a new session. Scope: gravity check, teleporter backup machinery + `TELEPORTER=` status/warn, Pi-hole in update-check/check/details, deploy `gravity`/`pihole-config` actions + settings validator, `server/pihole/settings` + manifest row, `bin.pihole`/`bin.piholeFtl`, `gravityDb`/`piholeVersions` context fields, `/etc/logrotate.d/pihole` file-check watch; `Lists` row re-sourced from the `lists` table; public-page Pi-hole credit dropped; owner deploys, confirms `check` green, then uninstalls Pi-hole on mini — the C1 rollback path ends.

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

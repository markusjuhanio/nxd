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
**Git Context**: `2a9d054` `remove the ecs scheme and generated lua pipeline` pushed to `origin/main`

**Verification Status**: Verified - No Issues (verify-changes round 6 clean after 22 low findings fixed over rounds 1–5)
**Pushed**: Yes (`2a9d054`)
**Deployed**: `2a9d054` on mini
**Status**: In progress — owner-verified on mini; bookkeeping commit + finalize pending

## [2026-11-21 20:51] [nxd] [main] roadmap 2b stage C2-1 pihole code out — implemented

**Objective & Rationale**: Roadmap 2b stage C2-1 — the Pi-hole application path out: `core/pihole/` (7 files), `core/users/ecs.ts`, `core/system/bundle-compare.ts` and the five dead commands (`who-ecs`, `sync-pihole-clients`, `own-domains-import`, `lists-import`, `bundle-compare`) deleted; own-domain writes go store-only. Plan `.agents/plans/2026-11-21-c2-1-pihole-code-out.md` — approved 2026-11-21 (3 plan-review rounds, round 3 clean; 18 findings fixed). Stage C2 was split owner-approved into C2-1 (this task) + C2-2 (ECS/generated `.lua`/`data-import` out) + C2-3 (ops cleanup + owner uninstalls Pi-hole).

**Implementation Plan Summary**:
- Own-domain logic moved to `core/users/own-domains.ts`, store-only: every write is `writeStore` (`files: []`) over `own_domains`; `users.cdb` re-embeds on the same commit (live ~1 s via the bundle watcher).
- New `service` own-domain target (`level='service'`, `target=''`): `deny-domain`/`del-domain`/`show-domains` accept it, `allow-domain service` refuses `invalid`; `service` reserved as a user name at both creation points (`addUser` name check, `addProfile` new-user branch `*_service` id check).
- Lifecycles drop `piApi`/group/`reloadlists`: `del-profile`/`del-user`/`del-account` drop their level's `own_domains` rows unconditionally (`ownStoreDrop`); `show-user`/`show-profile` lose the `Pi-hole group` output and go synchronous.
- `lists-update` gains the catalog sync (`syncListRows`, `ctx.listSources` hook): missing urls inserted, departed urls deleted, categories updated without resetting fetch status — `lists-import`'s replacement.

**Walkthrough Summary**:
- Implemented code + tests + all KIs/Finnish owner docs; `npm run check` green (609 tests).
- Test failure-injection rework: bundle publish stages via `install` spawns (not `cp`); own-domain drops can be bundle no-ops once no profile record remains — post-commit publish failures tested via missing `limits.lua`/second-profile `users.cdb` installs; `ExecError` propagates the child exit code (9, not 1).
- verify-changes round 1: 6 low findings fixed (stale comments, inverted `service`-shadowing direction, `piholeApiPass` citation, `show-domains` degraded-output claim, owner-doc folder list). Round 2: 1 low (`head -n 4` bash citation restored). Round 3: clean.
- Stale-reference sweep: remaining `pihole`/`gravity` references are intentional C2-3 scope (checks, backup, deploy, bin paths).

**Evidence**:
- Verified: `npm run check` (tsc + eslint + prettier + 609 tests) green on the final tree — command output this session.
- Verified: `git status` shows the full delete set (`core/pihole/` 7 files, `ecs.ts`, `bundle-compare.ts`, 5 commands + their tests); `core/users/own-domains.ts` + `tests/core/users/own-domains.test.ts` new — command output this session.
- Verified: `service` target resolves before user lookup (`own-domains.ts:58`, `show-domains.ts:47`); `allow-domain service` throws `invalid` (`allow-domain.ts:38-39`); writes go through `writeStore` with `files: []`; `usersCdbEntries`/`ruleApplies` level reach unchanged (`users-cdb.ts:38-58`) — file reads + verifier confirmation.
- Verified: `writeStore` commits the txn then always calls `publishUsersConfigCdb` (`core/store/publish.ts`) — file read this session.
- Verified: `syncListRows` insert/delete/update semantics and `listsUpdate` running it before the fetch loop (`db.ts:736-763`, `lists-update.ts:111-128`) — file read + verifier confirmation.
- Verified: owner mini run — `deploy` → `deployed 5faae6c`, `file-check accept` (322 entries), `check` flags only `services` (pihole-FTL DOWN, expected until C2-3); `Lists` `8h ago · 3.7M domains · fetch 15/15`, `Bundle` v18→v27 after `lists-update`.
- Verified: owner mini run — `commands` list drops the five deleted commands; `who-ecs` → command not found; `deny-domain`/`del-domain`/`allow-domain`/`show-domains` work store-only (`dig` → `0.0.0.0` on deny); `show-domains service` lists 14 flattened admin rules, `allow-domain service` refuses `service rules are deny-only`; `add-profile`/`del-profile` run without Pi-hole output; `lists-update` `15/15 ok` → `bundle: v27`; `data.log` audits `own-domain deny/del service`, `add-profile`, `del-profile`, `lists-update`.

**Execution Rules**: Pi-hole stays installed+stopped until C2-3 — `checks/gravity.ts`, `backup-infra.ts`, `deploy.ts`, `bin.pihole`/`piholeFtl`, `gravityDb`/`piholeVersions` context fields are intentional leftovers; `check` keeps flagging `services`/`lists` until C2-3. Rollback = `deploy` of the previous commit.

**Current Status / TODOs**:
- [x] Implementation + tests (609) + KIs + Finnish owner docs per plan docs list
- [x] verify-changes clean (3 rounds; 7 low findings fixed)
- [x] Plan "For the owner"/"Test it yourself" match the build
- [x] Commit `2118781` pushed to `origin/main` (+ `5faae6c` work-log bookkeeping)
- [x] Deployed `5faae6c` to mini; owner ran plan "Test it yourself" steps 1–15 — all pass

**Blockers**: None

**Files Modified**: new `core/users/own-domains.ts`; `core/{users,profiles,accounts}/lifecycle.ts`, `core/users/{users,users-cdb}.ts`, `core/profiles/profiles.ts`, `core/store/db.ts`, `core/system/{lists-update,commands}.ts`, `core/lists/{sources,blocklist}.ts`, `core/pure/{format,validate}.ts`, `core/runtime/context.ts`, `core/cdb/bundle.ts`, 11 `commands/users|system/*.ts`, `server/links`, `tests/*` (incl. new `tests/core/users/own-domains.test.ts`, `tests/helpers.ts`), `docs/ki/*`, `docs/manual/{01,02,05,06}`; deleted `core/pihole/` (7), `core/users/ecs.ts`, `core/system/bundle-compare.ts`, 5 commands + 7 test files
**Plan**: `.agents/plans/2026-11-21-c2-1-pihole-code-out.md`
**Git Context**: `2118781` `remove the pihole application path` + `5faae6c` `record c2-1 push in work-log` pushed to `origin/main`

**Verification Status**: Verified - No Issues (verify-changes round 3 clean after 7 low findings fixed); owner-verified on mini (all 15 plan test steps pass)
**Pushed**: Yes (`5faae6c`)
**Deployed**: `5faae6c` on mini
**Status**: Done — C2-1 live and verified; Pi-hole stays installed until C2-3

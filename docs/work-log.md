## [2026-11-20 18:19] [nxd] [main] roadmap 2b A3 list fetcher — implemented

**Objective & Rationale**: Roadmap 2b stage A task A3 of 5: build and validate the blocklist input files A4's CDB generator will read, while Pi-hole stays the live blocker. Plan `.agents/plans/2026-11-20-a3-list-fetcher.md` — approved by owner 2026-11-20; implemented same day.

**Implementation Plan Summary**:
- `core/lists/sources.ts` — `LIST_SOURCES` catalog (owner's 15 adlist urls → 8 categories) + `listFileName` (`sha256(url)[:16].txt` — the name A4 reads back). `lists-import` joins enabled `adlist` rows to the catalog (dry-run report default; `apply` = one audited full-table replace); `lists-update` cron-fetches 4×/day at :50 to `/var/lib/nxd/lists/`, keeps last good on fail/empty/>50% shrink; `check`/`details` `Lists` row shows ` · fetch ok/total` and `lists` warns failed/stale/empty-table.
- Shared Pi-hole row protocol `SEP`/`unhex` moved to `core/pihole/db.ts` (own-import + lists-import reuse the hex-armored `char(31)` wire format). `ServerContext` gains `listsDir`/`listsSrcDir`/`listFetch`.
- One `writeStore` transaction per run (`files: []` — `lists` feeds no generated file); orphan `*.txt` sweep each update; `file://` reads confined to `listsSrcDir` children.
- Owner call during review: a zero-name `file://` list is legitimate (repo-owned fi-scam is header-only) — the empty-list error applies to fetched urls only.

**Walkthrough Summary**:
- Implemented the full slice + tests (567/567), KIs and Finnish owner manuals; `npm run check` green.
- Four independent verify-changes rounds. r1: duplicated module rows in `core/01-shared-core.md` (fixed). r2: publish-scope checklist line missing the `lists` writers (fixed). r3 HIGH: fi-scam.txt is header-only → `lists-update` would report `14/15 ok` forever; owner chose option A (empty `file://` ok, shrink guard still applies when a local file loses its names). r4: no findings.

**Evidence**:
- Verified: `npm run check` — tsc, eslint, prettier, 567/567 tests (this session).
- Verified: review round 4 report — `Change review #4: no findings` (subagent, `.agents/reports/verification-findings.md`).
- Verified: new tests cover import dry-run/apply + counters, fetch ok/http-error/shrink/empty paths, `file://` confinement + empty-local semantics, orphan sweep, `check`/`details` suffix + warn cases, commands golden.
- Unverified: live mini `adlist` rows = the 15 catalog urls (owner's dump 2026-11-20 says so) — plan step `sudo lists-import` on mini.
- Unverified: real downloads produce `15/15 ok` + `check` `fetch 15/15` — plan server steps after push.

**Execution Rules**: Pi-hole remains the active blocker; a new blocklist goes into `LIST_SOURCES` + `lists-import apply`, not only the Pi-hole UI; `apply` is idempotent (full-table replace, resets fetch columns); last good file never replaced by a worse download.

**Current Status / TODOs**:
- [x] Core + commands + registration (links/commands/cron), tests, KI + Finnish owner docs
- [x] `npm run check` green; 4 review rounds, round 4 no findings
- [ ] Commit + push, deploy on mini
- [ ] Owner server test — the plan's steps (`lists-import` → `apply` → category counts → `lists-update` → file count → `check` → cron line → no-op rerun → fail/shrink checks → Pi-hole gravity/blocking)

**Blockers**: None

**Files Modified**: `core/{lists/sources,store/db,pihole/{db,own-import,lists-import},runtime/context,system/{commands,lists-update},checks/{lists,check,details}}.ts`, `commands/system/{lists-import,lists-update}.ts`, `commands/checks/{check-all,check-details}.ts`, `server/{links,cron/nxd}`, `tests/{helpers,core/{lists/sources,store/db,pihole/lists-import,system/{lists-update,commands},checks/{lists,check}},commands/{system/{lists-import,lists-update},checks/{check-all,check-details}}}.ts`, `docs/ki/{conventions,core/01-shared-core,server/{02-profiles-and-filtering,04-operations-and-deploy,05-monitoring-and-cli,06-conventions}}.md`, `docs/manual/{01-manual,02-reference,03-troubleshooting,05-recovery}.md`
**Plan**: `.agents/plans/2026-11-20-a3-list-fetcher.md`
**Git Context**: None yet — uncommitted on `main`

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-11-20 16:32] [nxd] [main] roadmap 2b A2 own-domain rules → SQLite — implemented

**Objective & Rationale**: Roadmap 2b stage A task A2 of 5: build the SQLite own-domain path (import + dual-write) while Pi-hole stays the live blocker, ahead of the later dnsdist CDB cutover. Plan `.agents/plans/2026-11-20-a2-own-domains.md` — approved by owner 2026-11-20; implemented same day.

**Implementation Plan Summary**:
- `own_domains` (level/target/name/kind/action/comment, UNIQUE on all five) + empty `lists` tables in STORE_SCHEMA with typed helpers; `own-domains-import` classifies gravity.db rows by group membership — own groups → profile/user/account rows, any non-own link → one service row per domainlist row, comment = admin reason, `domainlist.type` → action/kind. Dry-run default; `apply` = one audited replace transaction.
- `allow-domain`/`deny-domain`/`del-domain` dual-write Pi-hole-then-store (store only after `reloadlists` succeeds); `del-domain` cleans store orphans when Pi-hole reports no rule; `del-profile`/`del-user`/`del-account` drop level rows via `ownStoreDrop` after `ownDrop`+reload.
- Command registered in LIST + `server/links`; STORE_TABLES/restore-test, KIs and Finnish owner manuals updated.

**Walkthrough Summary**:
- Three independent review rounds (verify-changes). r1: `del-domain` count query made `strict` — a failed pihole-FTL call could masquerade as "no rule" and delete the store row; two Finnish wording fixes. r2: `LIST_SQL`/`LINK_SQL` now `replace(COALESCE(x,''),char(10),' ')` — NULL comment previously produced an empty line the parser skipped uncounted, and embedded newlines broke the line protocol; `*.name` display unified into `ownDomainShown` in `core/pure/validate.ts`.
- r3: no findings — verifier reproduced the SQL fixes against a fixture gravity.db (NULL comment, newline in comment and group name) and ran 535/535 tests in a temp copy.
- Owner mini run after deploy (`9f9b795`): dry run counted all 17 domainlist rows `invalid`. Root cause: the sqlite3 CLI prints control characters in caret notation — `char(31)` arrived as `^_` text, every line split to one field (unit tests faked stdout with real `\x1f` bytes and missed it). Fix: both queries `hex()`-armor the `char(31)`-joined row and `unhex()` decodes each line before splitting; reproduced + verified against a fixture gravity.db through real sqlite3 and `exec.run`. New Repo-checklist line records the CLI quirk. r4 review: no findings.
- `npm run check` green locally: tsc, eslint, prettier, 535/535 tests.

**Evidence**:
- Verified: schema/helpers `db.ts:550-681`; dual-writes `own-domains.ts:390-412,:467-477`; strict count `own-domains.ts:441`; lifecycle drops `accounts/lifecycle.ts:203-208`, `profiles/lifecycle.ts:438-443`, `users/lifecycle.ts:170-175`; importer `own-import.ts`; command `commands/system/own-domains-import.ts`.
- Verified: `npm run check` — 535/535 pass, lint/format/typecheck clean (this session).
- Verified: caret-notation bug reproduced and the `hex()`/`unhex` fix confirmed against a fixture gravity.db through real `sqlite3` + `exec.run` (local repro).
- Verified: owner mini run on `5e2dc24` — all 11 plan steps passed: dry-run report 17 rows (16 service + 1 profile), apply writes + `database:` line + `own-domains-import apply` audit entry, re-apply identical, `own_domains` counts `profile 1 / service 16`, `allow-domain` created `allow|exact|example.com|own`, `del-domain` removed it (count 0), `show-domains` empty, `check` clean.

**Execution Rules**: Pi-hole remains the active blocker; `show-domains` stays Pi-hole-backed; `lists` stays empty until A3; `apply` is idempotent (full-table replace); a store-write failure after a Pi-hole commit is the documented resync path (re-run `own-domains-import apply`).

**Current Status / TODOs**:
- [x] Store schema+helpers, importer, dual-writes, lifecycle cleanup, command+registration, tests, KI+owner docs
- [x] `npm run check` green; 4 review rounds, round 4 no findings
- [x] Commit + push `9f9b795` + `5e2dc24`, deployed on mini
- [x] Owner mini run — all 11 plan steps passed; roadmap A2 marked done

**Blockers**: None

**Files Modified**: `core/{store/db,pihole/own-domains,pihole/own-import,pure/validate,accounts/lifecycle,profiles/lifecycle,users/lifecycle,system/commands,system/restore-test}.ts`, `commands/system/own-domains-import.ts`, `server/links`, `tests/{core/store/db,core/pihole/own-domains,core/pihole/own-import,commands/system/own-domains-import,commands/users/{allow-domain,deny-domain,del-domain,del-profile},core/system/commands}.test.ts`, `docs/ki/{conventions,core/01-shared-core,server/{01-architecture-and-flow,02-profiles-and-filtering,04-operations-and-deploy,05-monitoring-and-cli,06-conventions}}.md`, `docs/manual/{01-manual,02-reference,05-recovery}.md`
**Plan**: `.agents/plans/2026-11-20-a2-own-domains.md`
**Git Context**: `9f9b795 add own-domain sqlite mirror and gravity import`, `5e2dc24 fix own-domains-import field separator protocol` on `main`, both pushed and deployed

**Verification Status**: Verified - No Issues
**Pushed**: Yes (5e2dc24)
**Deployed**: Yes (5e2dc24 — owner's `deploy` output `deployed 5e2dc24`, `check` clean)
**Status**: Done

## [2026-11-20 14:42] [nxd] [main] roadmap 2b A1 — dnsdist CDB behavior test implemented

**Objective & Rationale**: Roadmap item 2b stage A, task A1 of 5 (owner-approved order, test config first): prove the `newCDBKVStore` behaviours the A4 CDB generator relies on — suffix first-match, explicit `reload()` of an older-mtime file, bad-file handling — before the generator's key layout and reload design are fixed.

**Implementation Plan Summary**:
- Plan `.agents/plans/2b-a1-dnsdist-cdb-test.md` (plan ok, plan review done earlier): shared CDB writer `core/cdb/write.ts`, fixture command `commands/system/cdb-fixture.ts` (owner-run on mini, no `links`/`commands` entry), isolated dnsdist config `server/dnsdist/test-cdb.conf` on `127.0.0.1:39553`, two unit test files, KI + Finnish owner-doc updates.
- CDB format per cdb.cr.yp.to/format.html (2048-byte header, 256 pos/len pairs, djb2-xor hash, linear-probed tables ≥2× load, min 1 slot/table); `writeCdb` = binary atomic tmp+rename.
- Fixture variants `v1`/`v2`/`v1old`/`garbage`/`missing`/`empty`; CDB written before `VERSION` so reload never sees a half-written file; wire-format keys.
- dnsdist config: `newCDBKVStore(dir/blocklist.cdb, 0)` (auto-refresh off), exact `bxe` + suffix `bxs` lookups, marker-IP decider (`.30` exact / stored value suffix / `.254` miss), global `maintenance()` → `pcall(store:reload())` on VERSION change.

**Walkthrough Summary**:
- Self-review caught `CDB_TEST_DIR` used as a bare global (never defined → env override silently dead); fixed to `os.getenv("NXD_CDB_TEST_DIR")` per plan.
- Independent change review #1: 4 low findings, all docs — enumeration missing `cdb-fixture.ts`, `related_files` missing `test-cdb.conf`, two Finnish grammar fixes (`jota ei asenneta`, `testitiedostot`/`komentolistalla`); all fixed.
- `server/manifest` needed no rows: `commands/`+`core/` dir entries deploy the new files; `test-cdb.conf` stays repo-only by design.
- Owner mini run (dnsdist 2.1.3, `cdb` feature): all plan steps passed. Observed KVS behaviors for A4: suffix first-match, exact-qname tag, miss marker all correct; explicit `reload()` ignores mtime (v1old rollback proof); `garbage` (100 zeros) → `reload()` **throws** (pcall caught, one log line) and the store breaks — every lookup logs `Error while looking up a key` and misses until a later good `reload()` heals it; `missing` → `reload()` returns false without throwing, misses + repeated `last modification time` warnings even at `refreshDelay=0`; `empty` (2048 zeros) → `reload()` succeeds, clean empty store, all miss, no crash. Decision doc's "bad file → misses" holds; old data is NOT retained after a failed reload. Cosmetic upstream bug: error text contains literal `'+cdbfile+'` (path unsubstituted).

**Evidence**:
- Verified: `npm run check` green — tsc, eslint, prettier, 520/520 tests incl. 13 new (CDB round-trip via an independent in-test reader, fixture variants, usage errors).
- Verified: dnsdist KVS API signatures against dnsdist.org reference (`KeyValueStoreLookupAction(kvs, lookupKey, destinationTag)`, empty-tag-on-miss, wire-format default, `KeyValueStore:reload()`).
- Verified: full owner mini sequence — deploy `a4f2eca`, `file-check accept`, `check` clean; `--check-config` OK; supervised instance on `127.0.0.1:39553`; digs `.20`/`.10`/`.30`/`.254` per variant; reload lines `ok=true` for v2/v1old/empty/v1-heal, `ok=false`+exception for garbage, `ok=true err=false` for missing; `check` clean after stop, live dnsdist/Pi-hole/unbound untouched.

**Execution Rules**: Pi-hole stays the only blocker; nothing written to `/etc/dnsdist`; test instance was manual foreground on loopback, stopped after the run; A4 must never publish an unchecked CDB file — a bad publish means all lookups miss (with per-query error log spam) until a good reload heals it.

**Current Status / TODOs**:
- [x] Implement writer, fixture, test config, tests, docs; local gates green; change review findings fixed
- [x] Commit + push + deploy (`a4f2eca`), `file-check accept`, `check` clean
- [x] Owner mini run: all dig/reload expectations observed; bad-file behaviors recorded above

**Blockers**: None

**Files Modified**: `core/cdb/write.ts`, `commands/system/cdb-fixture.ts`, `server/dnsdist/test-cdb.conf`, `tests/core/cdb/write.test.ts`, `tests/commands/system/cdb-fixture.test.ts`, `docs/ki/core/01-shared-core.md`, `docs/ki/server/01-architecture-and-flow.md`, `docs/ki/server/06-conventions.md`, `docs/manual/02-reference.md`, `docs/plans/roadmap.md`
**Plan**: `.agents/plans/2b-a1-dnsdist-cdb-test.md`
**Git Context**: `a4f2eca add cdb writer and dnsdist behavior test config` on `main`, pushed and deployed

**Verification Status**: Verified - No Issues
**Pushed**: Yes (a4f2eca)
**Deployed**: Yes (a4f2eca)
**Status**: Done

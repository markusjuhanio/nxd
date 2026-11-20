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

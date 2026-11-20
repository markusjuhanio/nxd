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

**Evidence**:
- Verified: `npm run check` green — tsc, eslint, prettier, 520/520 tests incl. 13 new (CDB round-trip via an independent in-test reader, fixture variants, usage errors).
- Verified: dnsdist KVS API signatures against dnsdist.org reference (`KeyValueStoreLookupAction(kvs, lookupKey, destinationTag)`, empty-tag-on-miss, wire-format default, `KeyValueStore:reload()`).
- Unverified: all dnsdist runtime behavior — `dnsdist --check-config` + the dig sequence is the owner step on mini (plan steps 2–12); `garbage`/`missing`/`empty` reload outcomes unknown until observed.

**Execution Rules**: Pi-hole stays the only blocker; nothing written to `/etc/dnsdist`; test instance is manual foreground on loopback, stopped after the run; observed bad-file behavior feeds the A4 plan (decision-doc discrepancies are findings, not fixes here).

**Current Status / TODOs**:
- [x] Implement writer, fixture, test config, tests, docs; local gates green; change review findings fixed
- [ ] Commit + push + deploy, `file-check accept`, `check`
- [ ] Owner mini run: fixture v1 → `--check-config` → supervised dnsdist → digs (steps 5–11 of the plan) → paste outputs here for the work log

**Blockers**: None (owner mini access required for the runtime proof)

**Files Modified**: `core/cdb/write.ts`, `commands/system/cdb-fixture.ts`, `server/dnsdist/test-cdb.conf`, `tests/core/cdb/write.test.ts`, `tests/commands/system/cdb-fixture.test.ts`, `docs/ki/core/01-shared-core.md`, `docs/ki/server/01-architecture-and-flow.md`, `docs/ki/server/06-conventions.md`, `docs/manual/02-reference.md`, `docs/plans/roadmap.md`
**Plan**: `.agents/plans/2b-a1-dnsdist-cdb-test.md`
**Git Context**: uncommitted on `main`

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-11-20 13:43] [nxd] [main] roadmap 2b decision — target architecture moved into place

**Objective & Rationale**: Roadmap 2b — review the Fusion decision report, move it into `docs/plans/decisions/`, record the owner's answers and apply the roadmap follow-up.

**Implementation Plan Summary**:
- Direct task (docs-only): report `.agents/reports/decision-target-architecture.md` → `docs/plans/decisions/2026-11-20-target-architecture.md` with the owner answers inline (option 3 without the shadow run; stages A / compare script / C, stage D under item 7).
- `docs/plans/roadmap.md` item 2b links the decision and lists stage A + compare script + stage C as Planned tasks on the default worker; text fixes: category set per domain, two-lookup + explicit-reload points, ECS "numbers never reused" corrected; item 7.5 decided by the LAN answer (router DHCP change → stage C).

**Walkthrough Summary**:
- Change review round 1: 1 medium — the roadmap dnsdist bullet still put rate limits/counters in per-thread FFI; fixed to the shared-Lua step the decision chose.
- Round 2: 1 medium — the fix said "profile lookup" in per-thread FFI, but the lookup is the native `users.cdb` rule; fixed to "the DoH-path/SNI read and the rule checks on the record".
- Round 3: no findings.

**Evidence**:
- Verified: review rounds 1–3 (`.agents/reports/review-2b-target-architecture{,-r2,-r3}.md`); round 3 clean.
- Verified: commit `698f5b8` pushed — `git status -sb` clean and not ahead of origin.

**Execution Rules**: the decision doc keeps the draft analysis as written — the decided variant is recorded in "In short", the stage bullets and the "Decided" annotations; owner docs untouched (agent docs are English).

**Current Status / TODOs**:
- [x] Decision doc in place with owner answers, roadmap updated, reviewed, committed and pushed (`698f5b8`)

**Blockers**: None

**Files Modified**: `docs/plans/decisions/2026-11-20-target-architecture.md`, `docs/plans/roadmap.md`
**Plan**: None
**Git Context**: `698f5b8 add target architecture decision and roadmap stages` on `main`, pushed

**Verification Status**: Reviewed (docs) - no open findings
**Pushed**: Yes (698f5b8)
**Deployed**: Not needed (docs only)
**Status**: Done

## [2026-11-20 08:03] [nxd] [main] roadmap 2(c) owner docs — sqlite store data model + recovery

**Objective & Rationale**: Roadmap 2(c) — finish the Finnish owner docs for the SQLite data source: the store's role in the data model and the backup/restore coverage of `state/data.sqlite`.

**Implementation Plan Summary**:
- Direct task (docs-only); gaps found by reading the manual against `core/store/`, `core/system/{backup-infra,restore-test}.ts`, `commands/system/data-import.ts` and `server/dnsdist/dnsdist.conf`.
- `05-recovery.md`: `state/data.sqlite` added to backup contents and restore-test text; new move step installs it to `/var/lib/nxd/data.sqlite` (dir 700, file 600, root); absent-snapshot path → `data-import apply` after deploy, accounts recreated by hand.
- `02-reference.md`: Tietomalli gains the store-authority paragraph (transaction → `data.log` → regenerated `.lua`); table cells name the tables; `debug.lua` joins the dnsdist re-read list, the file table and the not-in-repo list.
- `01-manual.md`/`03-troubleshooting.md`: `debug.lua` joins the polled files; permission advice names the three generated files (`safesearch.lua` stays root:root 644).

**Walkthrough Summary**:
- Reviewer round 1: 3 low findings — account row missing the `limits`-table note, `data/debug.lua` missing from the file table, stale permission line in `03`.
- Round 2 caught the round-1 fix's too-broad `data/*.lua` glob (`safesearch.lua` is root:root 644 — a bare `chmod 640` locks out `_dnsdist`); named set applied in both docs.
- Round 3: no findings.

**Evidence**:
- Verified: reviewer rounds 1–3 (`.agents/reports/review-2c-owner-docs{,-r2,-r3}.md`); round 3 clean.
- Verified: commit `4c4a25c` pushed — `git status -sb` clean and not ahead of origin.

**Execution Rules**: owner docs are Finnish; `safesearch.lua` is root:root 644 — never chmod it with the generated set.

**Current Status / TODOs**:
- [x] Owner docs updated, reviewed, committed and pushed (`4c4a25c`)

**Blockers**: None

**Files Modified**: `docs/manual/{01-manual,02-reference,03-troubleshooting,05-recovery}.md`
**Plan**: None
**Git Context**: `4c4a25c document sqlite store and restore in owner docs` on `main`, pushed

**Verification Status**: Reviewed (docs) - no open findings
**Pushed**: Yes (4c4a25c)
**Deployed**: Not needed (docs only)
**Status**: Done

## [2026-11-20 20:36] [nxd] [main] roadmap 2b A4 CDB generator — implemented, owner tests pending

**Objective & Rationale**: Roadmap 2b stage A task A4 of 5: build `blocklist.cdb` + `users.cdb`, the shared TypeScript CDB reader and the versioned `/var/lib/nxd/bundle/` folder, while Pi-hole stays the live blocker. Plan `.agents/plans/2026-11-20-a4-cdb-bundle.md` — approved by owner 2026-11-20; implemented across two sessions.

**Implementation Plan Summary**:
- Shared cdb modules: `core/cdb/{read,names,records}.ts` new + `write.ts` gains `writeCdbStream` (file-descriptor writer for list-scale inputs, byte-identical to `buildCdb`); `core/cdb/bundle.ts` `publishBundle` — sha-skip, `v<n>` staging→rename, MANIFEST sha256, `current` temp-symlink flip, read-back verify, keep-3, hard-link carry-over.
- Generators: `core/lists/blocklist.ts` (list files → temp sqlite → revName-sorted merged masks with ancestor propagation) and `core/users/users-cdb.ts` (store → v1 records keyed by DoH path + DoT SNI, own-domain merge mirroring Pi-hole groups); `PROFILE_CATEGORY_SETS` in `core/lists/sources.ts`.
- Wiring: `writeStore` republishes `users.cdb` on every commit, `lists-update` republishes `blocklist.cdb` on every non-empty run, `data-import republish` refreshes `users.cdb` explicitly, new `bundle-build` command (`needsRoot`); `ServerContext.bundleDir`.

**Walkthrough Summary**:
- Implemented the full slice + tests + KI/owner-doc updates; `npm run check` green (609 tests).
- Change review round 1: 7 Low findings — stale KI facts, two Finnish owner-doc errors + one invented word, `bundle-build` creating a missing store, `.manifest-*`/`.current-*` crash leftovers never swept, blocklist stats never printed, one tautological test assertion. All fixed (docs corrected; store guard `existsSync`; sweep extended; `blocklist.cdb: N names (F files, M missing, S skipped)` printed by both commands; assertion replaced by the MANIFEST sha check) plus the two planned-but-missing test goldens added (`publish.test.ts` writeStore→users.cdb, `data-import.test.ts` republish output).
- Change review round 2: no findings; verifier re-ran the suite in a temp copy (609/609, tsc/eslint/prettier clean).

**Evidence**:
- Verified: `npm run check` — tsc, eslint, prettier, 609/609 tests (this session).
- Verified: change review round 2 report — `Change review #2: no findings`, all round-1 fixes verified at their cited lines (`.agents/reports/verification-findings.md`).
- Verified: new tests cover reader round-trip/corrupt inputs, stream-writer byte-equality, both value encodings, blocklist normalize/masks/propagation, users.cdb fields/keys/own-domain merge, bundle publish/skip/hard-link/keep-3/verify-fail/version-monotonic, writeStore + listsUpdate + republish + command goldens.
- Unverified: real-server behaviour — `sudo bundle-build` (~3.2M names sort), `lists-update` tail, `data-import republish` output — owner mini run pending after push (plan "Test it yourself", 7 steps).

**Execution Rules**: Pi-hole remains the active blocker; nothing reads `/var/lib/nxd/bundle` yet (A5 `why`/`inspect`, stage-C dnsdist consume it); profile→category mapping is code (`PROFILE_CATEGORY_SETS`), not a Pi-hole group edit; `/var/lib/nxd/bundle` is regenerated, not backed up.

**Current Status / TODOs**:
- [x] Core + commands + server link, tests, KI + Finnish owner docs
- [x] `npm run check` green; change review rounds 1–2 done, round 2 no findings
- [ ] Commit + push, deploy on mini
- [ ] Owner mini run — 7 plan "Test it yourself" steps (`after push`)

**Blockers**: None

**Files Modified**: `core/cdb/{read,names,records,bundle}.ts` [new], `core/cdb/write.ts`, `core/lists/{blocklist,sources}.ts`, `core/users/users-cdb.ts` [new], `core/system/{bundle-build,lists-update,commands}.ts`, `core/store/publish.ts`, `core/runtime/context.ts`, `commands/system/{bundle-build,lists-update,data-import,cdb-fixture}.ts`, `server/links`, `tests/helpers.ts` + new/changed tests under `tests/{core/{cdb,lists,users,system,store},commands/system}/`, `docs/ki/{conventions,core/01-shared-core,server/{02-profiles-and-filtering,04-operations-and-deploy,05-monitoring-and-cli,06-conventions}}.md`, `docs/manual/{01-manual,02-reference,05-recovery}.md`
**Plan**: `.agents/plans/2026-11-20-a4-cdb-bundle.md`
**Git Context**: uncommitted on `main` (HEAD `ba22afb`)

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

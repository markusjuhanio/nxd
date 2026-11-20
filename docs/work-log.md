## [2026-11-20 07:18] [nxd] [main] roadmap 2(b3-3) check/details/live → store render

**Objective & Rationale**: Roadmap 2(b3-3), last of three b3 reader-migration tasks: `check`/`details`/`live` read the SQLite store's rendered `users.lua` text instead of the generated file; file-check stops watching the three store-generated `data/*.lua`; `check` verifies generated files match the database.

**Implementation Plan Summary**:
- Plan: `.agents/plans/2026-11-20-b3-3-check-readers-db.md` — owner approved 2026-11-20.
- `renderedStoreFiles`/`storeFileDiffs` in `core/store/publish.ts` back the readers + `lua-drift` warn; `snapshot()` excludes the three files via `! -path`; `safesearch.lua` stays watched.
- `data-import republish` regenerates the files from the store (the `lua-drift` fix; never parses them, works on malformed files); beyond the literal work-order text, flagged in the plan.
- Plan review: 2 rounds, 1 major + 8 minor, all fixed (`.agents/reports/plan-review-b3-3-check-readers-db{,-r2}.md`).

**Walkthrough Summary**:
- `core/checks/{check,details}.ts`, `core/system/live.ts`: `usersText` = `renderedStoreFiles(ctx)?.usersLua ?? ''` fed to the unchanged `dohTokens`/`firstDohPath`/`sni=` logic; missing store degrades like a missing file did.
- `check.ts`: `lua-drift` warn when the store exists and `storeFileDiffs` is non-empty (missing file counts); lands on the `network` side.
- `core/checks/files.ts`: `! -path` exclusions on the `-type f` find only; `-type l` untouched.
- `commands/system/data-import.ts`: `republish` branched before the file reads; guards: missing store → `data store missing` (no empty db created), all-empty store + a file holding content it cannot reproduce → `data store is empty`; audit before publish like `writeStore`.
- `generatedTargets` exported from publish.ts so the guard reuses the canonical file↔render mapping. KI docs + Finnish owner docs updated (01/02/03/04 manual).

**Evidence**:
- Verified: `npm run check` green this session — tsc/eslint/prettier clean, 507/507 tests.
- Verified: verify-changes rounds 1–3 — round 1: 1 medium (empty store wiped populated files) + 1 low, fixed; round 2: 1 medium (guard too broad — legit emptied store refused) + 1 low, fixed; round 3: no findings (`.agents/reports/verification-findings.md`).
- Verified: owner deploy `8c62bb9` + all 9 mini test steps passed — `files.base` has no `data/*.lua` rows, `debug.lua` drift → `CHECK lua-drift` → `data-import republish` (`debug.lua: written`) → clean `check`; `data-import` dry run reports all three `identical`.

**Execution Rules**: command output unchanged; generated-file formats and dnsdist consumption untouched; `safesearch.lua` stays in file-check; `data-import` dry-run/`apply` semantics unchanged; republish never parses the files.

**Current Status / TODOs**:
- [x] Implement per plan
- [x] `npm run check` green (507/507)
- [x] `verify-changes` — 3 rounds, all findings fixed, round 3 clean
- [x] Commit + push (`8c62bb9`)
- [x] Owner deploy + all 9 mini test steps passed (baseline 311 entries, `data/*.lua` gone from `files.base`; `-- test` drift → `CHECK lua-drift` → `republish` wrote `debug.lua` → clean; dry run identical)

**Blockers**: None

**Files Modified**: `commands/system/data-import.ts`; `core/{checks/{check,details,files},store/publish,system/{commands,live}}.ts`; tests `{helpers,commands/{checks/check-all,system/data-import}.test,core/{checks/{check,files},store/publish,system/commands}.test}.ts`; docs `ki/{conventions,core/{01-shared-core,README},server/{02-profiles-and-filtering,04-operations-and-deploy,05-monitoring-and-cli}}.md`, `manual/{01-manual,02-reference,03-troubleshooting,04-incident}.md`
**Plan**: `.agents/plans/2026-11-20-b3-3-check-readers-db.md` (deleted at Finalize)
**Git Context**: `8c62bb9 move check/details/live to the store render` on `main`, pushed

**Verification Status**: Verified - No Issues (verify-changes rounds 1–3)
**Pushed**: Yes (8c62bb9)
**Deployed**: Yes (8c62bb9, owner `deploy` output)
**Status**: Done

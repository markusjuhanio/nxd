## [2026-11-20 06:25] [nxd] [main] roadmap 2(b3-2) row readers → DB — done

**Objective & Rationale**: Roadmap 2(b3-2), second of three b3 reader-migration tasks: the remaining command-facing readers (`accounts`/`lifecycle`, `usage`, `getDebugState`, `sync-pihole-clients`, `why`, `build-public-page`) read the SQLite store instead of the generated `users.lua`/`limits.lua`/`debug.lua`; command output unchanged, generated files stay for dnsdist.

**Implementation Plan Summary**:
- Plan: `.agents/plans/2026-11-20-b3-2-row-readers-db.md` — owner approved 2026-11-20.
- Boundary fixed by the plan: b3-2 = row/entity readers above + helper deletion + one `listDebugRows` helper; b3-3 (next) = `check`/`details`/`live`, file-check stop-watching `data/*.lua`, generated-file-vs-store verification.
- Plan review: 2 rounds, 4 low findings, all fixed (`.agents/reports/plan-review-b3-2-row-readers-db{,-r2}.md`).

**Walkthrough Summary**:
- `core/store/db.ts`: `listDebugRows` (`ORDER BY seq`, duplicates kept) backs `getDebugState` + `loadStoreRows`.
- `core/accounts/accounts.ts`: `accountRowStats` moved here taking `ProfileRow[]`; `listAccounts`/`getAccount` read `storeProfiles` + `storeLimits`.
- `core/accounts/lifecycle.ts`: `setAccountQuota` counts store profile rows (missing-users.lua empty-count branch removed — missing store fails at account lookup); `deleteAccount` uses `storeAccountUsers`.
- `core/dnsdist/usage.ts`: ACC/OFF maps over `storeProfiles`. `core/dnsdist/debug.ts`: `getDebugState` resolves via `resolveStoreUser` + `listDebugRows` last-in-seq-wins. `core/pihole/clients.ts`: rows via `storeProfiles`. `core/checks/why.ts`: `resolveStoreUser` + `storeProfileRow` (unknown user still reaches `profile not found`). `core/system/build-public-page.ts`: `requireStoreUser` + `storeProfileRow` per card profile.
- Deleted helpers (zero refs): `parseUsersLua`, `luaField`, `luaFields`, `acctLines`, `accountUsers`, `requireUser`, `parseLimitsLua`, `parseDebugLua`; `dohTokens`/`firstDohPath` stay for b3-3.
- Tests: non-canonical `usersLua` fixtures that silently kept FIXTURE rows reworked onto `seedStore`/`fixtureRows` (usage unknown-acct, build-public-page work-only, why bad-ECS); obsolete missing-users.lua quota test deleted; helper-parser tests dropped.
- KI docs synced (`01-shared-core` rows, `core/README` b3-2 entry, `conventions.md`, `02`/`05` server KIs); Finnish owner docs updated (`02-reference` ×2, `01-manual` ×1).

**Evidence**:
- Verified: `npm run check` green this session — tsc/eslint/prettier clean, 496/496 tests.
- Verified: grep — no `ctx.usersLua`/`limitsLua`/`debugLua` reader remains in the b3-2 scope; only b3-3 (`checks/{check,details}.ts`, `system/live.ts`), store render/publish and `data-import` still touch the files.
- Verified: owner deploy `2eda9aa` + all 14 mini test steps passed (step 11 re-scoped `nxd_tv`→`nxd_markus`: `nxd_tv` has 0 queries/7d, idle profile prints nothing).

**Execution Rules**: command output text unchanged; dnsdist/generated-file rendering untouched; `data-import` and `safesearch.lua` stay file-based by design.

**Current Status / TODOs**:
- [x] Implement per plan
- [x] `npm run check` green
- [x] `verify-changes` — round 1: 1 low (stale debug.test.ts header, fixed); round 2 on the delta: no findings
- [x] Commit + push (`2eda9aa`)
- [x] Owner deploy + all 14 mini test steps passed

**Blockers**: None

**Files Modified**: `core/{accounts/{accounts,lifecycle},checks/why,dnsdist/{debug,limits,usage},pihole/clients,store/db,system/build-public-page,users/users}.ts`; tests `core/{users/users,dnsdist/{limits,usage,debug},accounts/lifecycle,system/build-public-page}.test.ts` + `commands/checks/why.test.ts`; docs `ki/{conventions,core/{01-shared-core,README},server/{02-profiles-and-filtering,05-monitoring-and-cli}}.md`, `manual/{01-manual,02-reference}.md`
**Plan**: `.agents/plans/2026-11-20-b3-2-row-readers-db.md` (deleted at Finalize)
**Git Context**: `2eda9aa move remaining row readers to sqlite store` on `main`, pushed

**Verification Status**: `npm run check` green (496/496); Verified - No Issues (`.agents/reports/verification-findings.md`, verify-changes rounds 1–2)
**Pushed**: Yes (2eda9aa)
**Deployed**: Yes (2eda9aa, owner `deploy` output)
**Status**: Done

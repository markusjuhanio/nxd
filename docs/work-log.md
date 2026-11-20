## [2026-11-20 05:54] [nxd] [main] roadmap 2(b3-2) row readers → DB — implemented, review clean, owner tests pending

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
- Unverified: command output on the live server (owner test steps pending).

**Execution Rules**: command output text unchanged; dnsdist/generated-file rendering untouched; `data-import` and `safesearch.lua` stay file-based by design.

**Current Status / TODOs**:
- [x] Implement per plan
- [x] `npm run check` green
- [x] `verify-changes` — round 1: 1 low (stale debug.test.ts header, fixed); round 2 on the delta: no findings
- [ ] Owner tests per plan (deploy → file-check accept → show-accounts → add/set-quota/del-account t3st02 → usage → sync-pihole-clients → debug-user/log → why → build-public-page), then commit/push

**Blockers**: None

**Files Modified**: `core/{accounts/{accounts,lifecycle},checks/why,dnsdist/{debug,limits,usage},pihole/clients,store/db,system/build-public-page,users/users}.ts`; tests `core/{users/users,dnsdist/{limits,usage,debug},accounts/lifecycle,system/build-public-page}.test.ts` + `commands/checks/why.test.ts`; docs `ki/{conventions,core/{01-shared-core,README},server/{02-profiles-and-filtering,05-monitoring-and-cli}}.md`, `manual/{01-manual,02-reference}.md`
**Plan**: `.agents/plans/2026-11-20-b3-2-row-readers-db.md`
**Git Context**: `c6ca39b` (b3-1) on `main`, pushed; this entry + the implementation uncommitted

**Verification Status**: `npm run check` green (496/496); Verified - No Issues (`.agents/reports/verification-findings.md`, verify-changes rounds 1–2)
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-11-20 05:23] [nxd] [main] roadmap 2(b3-1) users/profiles readers → DB — implemented, review clean, owner tests pending

**Objective & Rationale**: Roadmap 2(b3-1), first of three b3 reader-migration tasks: users/profiles readers and rate-limit read mode read the SQLite store (`/var/lib/nxd/data.sqlite`) instead of parsing generated `users.lua`/`limits.lua`; the generated files stay for dnsdist.

**Implementation Plan Summary**:
- New store readers: `storeProfiles`/`storeProfileRow`/`storeAccountUsers`/`requireStoreUser`/`profilePairsOf`/`storeProfilePairs` in `core/users/users.ts`, `storeLimits` in `core/dnsdist/limits.ts`, `listLimitRows` in `core/store/db.ts`.
- `listUsers`/`getUser`, profile readers (`getProfile`/`updateProfile`/`findEcsOwners`/`resolveOwnTarget`/`ownIps`/`ownLinkProfile`/`deleteUser`) and 13 `commands/users/*` files read the store; `rate-limit` read mode reads the `limits` table.
- `fixtureCtx` seeds `limits`/`debug`/`users` tables from canonical fixture text; store-dependent tests reworked onto `seedStore`/`fixtureRows`.

**Walkthrough Summary**:
- Review round 1: empty `user`/`profile` pair parity restored via `profilePairsOf`/`storeProfilePairs`; `fixtureCtx` `limitsLua` seeding + stale comments fixed.
- Review round 2: `storeAccountUsers` drops `user=""` rows like the old `[^"]+` grep (hand-edited import edge only); KI lifecycle row helper name corrected. The finding's `acct` part was a false positive — `replaceStoreRows` rejects per-user inconsistent acct (`core/store/db.ts:157-166`).
- Review round 3: clean, no findings.
- Writers, renderers, publishing, dnsdist config and every command's output text unchanged; deleted helpers `userProfilePairs`/`firstProfileRowLine`/`profileRowNeedle` have zero references.

**Evidence**:
- Verified: `npm run check` green — tsc, eslint, prettier, 505/505 tests (this session).
- Verified: change review #3 clean — no findings (`.agents/reports/verification-findings.md`); all round 1–2 findings fixed.
- Unverified: on-server behavior — owner runs the plan's 16 mini test steps after push.

**Execution Rules**: generated-file rendering, publishing and dnsdist consumption untouched; command output text unchanged; surviving file readers (`accounts`, `checks`, `usage`, `debug`, `clients`, `build-public-page`, `live`) stay until b3-2/b3-3.

**Current Status / TODOs**:
- [x] Implement per plan + tests + KI docs
- [x] `npm run check` green
- [x] `verify-changes` independent review → clean (3 rounds)
- [x] Commit + push (`c6ca39b`)
- [x] Owner deploy + all 16 mini test steps passed

**Blockers**: None

**Files Modified**: 13 `commands/users/*.ts`; `core/{store/db,dnsdist/limits,pihole/own-domains,profiles/{profiles,mobileconfig},users/{users,lifecycle,ecs}}.ts`; `tests/{helpers,core/users/users,core/dnsdist/limits,core/pihole/own-domains,core/profiles/profiles,commands/users/update-profile}.test.ts`; `docs/ki/{conventions,core/{README,01-shared-core},server/{02,05}-*}.md`
**Plan**: `.agents/plans/2026-11-20-b3-1-users-profiles-readers-db.md` (deleted at Finalize)
**Git Context**: `c6ca39b move users/profiles readers to sqlite store` on `main`, pushed

**Verification Status**: Verified - No Issues
**Pushed**: Yes (c6ca39b)
**Deployed**: Yes (c6ca39b, owner `deploy` output)
**Status**: Done

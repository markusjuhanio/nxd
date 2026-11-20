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

## [2026-11-20 02:44] [nxd] [main] roadmap 2(b2-3) users/profiles → SQLite — done, owner tests passed

Plan: `.agents/plans/2026-11-20-b2-3-users-profiles-sqlite.md` (approved 2026-11-20). Implementation complete per plan: `users`/`profiles` tables authoritative, `users.lua` generated; every profile write is one `writeStore` transaction publishing only `users.lua` with a `data.log` audit line.

**Implementation Summary**:
- `core/store/db.ts`: `UserRow` + `listUserRows`/`getUserRow`/`insertUserRow`/`deleteUserRowIfProfileless`, `getProfileRow`/`listProfileRows`/`insertProfileRow`/`deleteProfileRows`/`setProfileField` (dl/path/sni whitelist, expected-old `WHERE`) /`setProfileStats`.
- `core/profiles/lifecycle.ts`: `addProfile`/`deleteProfile`/`rotateField`+3 wrappers on `writeStore`; duplicate/quota/ECS checks inside the transaction; `add-profile` post-commit failure → compensating delete + `… rollback` audit + `failed, restoring old files`; `.bak`/`cp -p`/`checkDnsdistConfigRoot` gone.
- `core/users/lifecycle.ts`: `addUser` checks via `addProfile`'s `opts.checks` hook (same txn); `setUserStats` async via `writeStore` (`profiles.stats_off`); `deleteUser` unchanged flow, one txn per profile.
- `core/users/users.ts`: `resolveUser` accepts `{acct,user}` rows, `resolveStoreUser` added; 4 surgery helpers deleted.
- `core/dnsdist/limits.ts`: `applyLimit` user check via `getUserRow`; `core/dnsdist/dnsdist.ts`: check-config helpers deleted; `commands/users/set-stats.ts`: awaits async `setUserStats`.
- Tests: `fixtureCtx` seeds the store from the effective `usersLua`; obsolete `.bak`/check-config tests rewritten as post-commit-failure tests; new `db.test.ts` helper coverage; `lifeRunner` extended (`dropCode`).

**Evidence**:
- Verified: `npm run check` green — tsc, eslint, prettier, 499/499 tests (this session, twice).
- Verified: change reviews #1–#2 clean after 2 low doc fixes; verifier reproduced add/rotate/delete end-to-end in a temp copy.
- Verified: owner on mini at `46fc0ea` — all 13 plan test steps passed (deploy, add-account/user/profile, set-stats, 3 rotates, deletes, `data.log` audit lines, `data-import` dry run `users.lua: identical`, cleanup + `check` clean).
- Docs updated: `docs/ki/{conventions.md,core/{README,01-shared-core}.md,server/{02,04,05}-*.md}`, Finnish `docs/manual/02-reference.md`.

**Current Status / TODOs**:
- [x] Implement per plan + tests + docs
- [x] `npm run check` green
- [x] `verify-changes` independent review → findings fixed, round 2 clean
- [x] Commit + push (`46fc0ea`)
- [x] Owner deploy + all 13 mini test steps passed

**Blockers**: None

**Files Modified**: core/{store/{db,import,render}.ts,profiles/lifecycle.ts,users/{lifecycle,users}.ts,dnsdist/{limits,dnsdist}.ts}, commands/users/{set-stats,rotate-doh-path,rotate-download-path}.ts, tests/{helpers.ts,core/{store/db,users/{lifecycle,users}}.test.ts,commands/users/{add-profile,del-profile,rotate-doh-path}.test.ts}, docs/ki/*, docs/manual/02-reference.md, docs/plans/roadmap.md
**Plan**: deleted at Finalize (all 13 owner test steps passed); plan-review + owner-docs reports remain in `.agents/reports/`
**Git Context**: `46fc0ea move users/profiles writers to sqlite store` on `main`, pushed

**Verification Status**: Verified - No Issues (reviews #1–#2: #1 had 2 low doc-staleness findings — fixed; #2 clean)
**Pushed**: Yes (46fc0ea)
**Deployed**: Yes (46fc0ea, owner `deploy` output)
**Status**: Done

## [2026-11-20 02:20] [nxd] [main] roadmap 2(b2-3) users/profiles → SQLite — plan approved, not started

Plan: `.agents/plans/2026-11-20-b2-3-users-profiles-sqlite.md` — approved by owner 2026-11-20 (4 plan-review rounds, clean); implementation starts in a new session. Design: all profile writes via `writeStore` (BEGIN IMMEDIATE → audit → publish `users.lua`), checks + ECS allocation inside the transaction, compensating delete on add-profile post-commit failure, `.bak`/check-config machinery removed.

## [2026-11-20 01:54] [nxd] [main] roadmap 2(b2-2) accounts → SQLite — done, owner tests passed

**Objective & Rationale**: Roadmap item 2 task (b2), step 2 of 4: account data (id, contact, max_users, max_profiles) moves from `accounts.lua` into `/var/lib/nxd/data.sqlite`; the file is retired to parser-fixture text. Decision `docs/plans/decisions/2026-11-19-data-source.md`; owner decision: `data-import` never reads `accounts.lua` — restoring a pre-store backup loses accounts.

**Implementation Plan Summary**:
- `db.ts`: `readStore` (absent db → `null`) + `listAccountRows`/`getAccountRow`/`insertAccountRow`/`setAccountQuotaRow`/`deleteAccountRow`; quotas stay verbatim text (`08` survives).
- `accounts/lifecycle.ts`: `addAccount` commits row + shared `@id` 150 qps limit in one `writeStore` (audit `add-account`, publish `limits.lua`); `setAccountQuota` updates the row via `writeStore` (audit, `files: []`, in-txn 0-row re-check → `unknown account`); `deleteAccount` removes row + `@acct` limit atomically, own-domain cleanup unchanged.
- All readers on the store: `show-accounts`, `show-account`, `check` counts, `add-user`/`add-profile` quotas, `rate-limit @account`, own-domain `@account`, `del-account` pre-checks; `accountsLua` removed from `ServerContext`.
- `data-import` takes accounts from `listAccountRows` inside the apply transaction; never reads `accounts.lua`.

**Walkthrough Summary**:
- `npm run check` green (typecheck, eslint, prettier, 501 tests); fixture `accounts.lua` text kept only for `parseAccountRows` tests via `seedStore`/`fixtureRows`.
- Change review #1: 7 low/style doc findings — all fixed; #2: 1 low (restore runbook missing account-loss consequence) — fixed; #3: clean.
- KI (`core/01`, `conventions`, server 02/04/05) + Finnish owner doc `02-reference.md` updated, incl. restore-gap warning.

**Evidence**:
- Verified: `npm run check` — tsc, eslint, prettier clean, 501/501 tests pass (this session, twice).
- Verified: change reviews #1–#3, all findings fixed, final round clean.
- Verified: owner on mini — all 16 plan test steps passed on `9de0ee4` (steps 1–2 substituted by a store/file parity check + `data-import apply`: store and `accounts.lua` agreed on `nxd` 5/20 before the file moved to `/var/lib/nxd/accounts.lua.retired`); audit `data.log` shows `data-import apply`, `add-account t3st01`, `set-quota t3st01 6 21`, `del-account t3st01`; `check` Files · OK, 1 account.

**Execution Rules**: `users.lua`/profiles/`debug_expiries` stay file-authoritative until b2-3/b2-4; `accounts.lua` moves to `/var/lib/nxd/accounts.lua.retired` on mini, never deleted.

**Current Status / TODOs**:
- [x] Implement per plan + tests + docs
- [x] `npm run check` green; reviews clean
- [x] Commit + push (`9de0ee4`)
- [x] Owner ran the 16 mini test steps — all passed (`9de0ee4`)

**Blockers**: None

**Files Modified**: core/{store/{db,import,render}.ts,accounts/{accounts,lifecycle}.ts,dnsdist/limits.ts,checks/check.ts,pihole/own-domains.ts,profiles/lifecycle.ts,users/lifecycle.ts,runtime/{context,fsx}.ts,pure/model.ts}, commands/{users/{add-account,del-account,set-quota,show-accounts}.ts,system/data-import.ts}, tests/ (helpers + 15 files), docs/ki/{conventions.md,core/{README,01-shared-core}.md,server/{02,04,05}-*.md}, docs/manual/02-reference.md, docs/plans/roadmap.md
**Plan**: file deleted at Finalize (all 16 owner test steps passed); plan-review reports remain in `.agents/reports/`
**Git Context**: `9de0ee4 move accounts writer to sqlite store` on `main`, pushed

**Verification Status**: Verified - No Issues (reviews #1–#3; final round clean)
**Pushed**: Yes (9de0ee4)
**Deployed**: Yes (9de0ee4, owner `deploy` output)
**Status**: Done

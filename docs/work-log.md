## [2026-11-25 10:48] [nxd] [main] G security-scan fixes

**Objective & Rationale**: Fourth infra-scan pass (`.agents/reports/security-scan-findings.md`, verified by `.agents/reports/review-security-scan.md`): 2 medium + 5 low confirmed — orphaned own-domain rules after entity deletes, unbound `private-address` missing loopback, deploy option-shaped payloads + action-text linter gate, dnsdist restart on an unverified cert pair, `build-public-page` accepting any user, `cdb-fixture` /tmp symlinks. Extras owner picked 2026-11-25: sshd `KbdInteractiveAuthentication no`, `restore-test` tar member pre-scan, WireGuard 51820 gap recorded as accepted.

**Implementation Plan Summary**:
- Own-domain row drops move inside the delete transactions (profile+user in `deleteProfile`'s `writeStore`, account in `deleteAccount`'s); `ownStoreDrop`/`dropOwnStoreRows` go; `openStore` sweeps pre-existing orphans.
- `deploy.ts`: `VALID_ACTION` payload patterns reject leading `-`; the post-action loop re-checks pending-file lines; the linter gate keys on changed `/etc/<svc>/` paths.
- `syncDnsdistCert` verifies the source pair with `openssl` before install/restart; `build-public-page` confirms non-`nxd_public`; `cdb-fixture` realpaths under real `/tmp`; `restore-test` scans tar member names.

**Walkthrough Summary**:
- Plan approved 2026-11-25, not started: check-plan ok; plan review #1 found 5 lows (internal names, packed test steps, missing echo checks, two cites, missing doc spots) — fixed; #2 clean.
- Owner scope picks 2026-11-25: findings + SSH pin + tar pre-scan, WireGuard recorded accepted, confirm prompt for `build-public-page`, one task.
- Implemented per plan in four parallel worker chunks + parent config edits; `npm run check` green.
- Regression caught and fixed: `openStore`'s orphan sweep needed the write lock → raw busy error on a held store; now skips on `SQLITE_BUSY` (next open retries), `readStore` keeps WAL reads.
- Change review #1: 4 low (`commands` text for the two new behaviors, Finnish grammar at manual :178/:640, roadmap `<hash>` placeholder pending the commit, stale `dropOwnStoreRows` comment) — fixed; #2 no findings.

**Evidence**:
- Verified: `check-plan.sh` → plan ok; plan review #2 no findings (`.agents/reports/plan-review-security-scan-fixes.md`).
- Verified: `server/manifest` ends with a newline; `git rev-list --count HEAD` = 628; `git log -S 'PRIVATE KEY'` / `-S 'BEGIN.*PRIVATE'` over `--all` clean (this session).
- Verified: `npm run check` — tsc/eslint/prettier clean, 659/659 tests (this session, after the busy-sweep fix).
- Verified: change review #2 no findings (round 1's 4 lows fixed in-file); docs review of the roadmap hash clean.
- Verified: owner server steps on `e5cb362` (this session) — `git pull` + `sudo deploy` → `deployed e5cb362`; `file-check accept` → `baseline saved: 313 entries`; `check` all rows OK; seeded `ghost` own_domains row swept on store open (`count(*)` → `0`); `unbound-checkconf -o private-address` lists `127.0.0.0/8` + `::1/128`; `sshd -T` → `kbdinteractiveauthentication no`, forwarding `x11`/`tcp`/`agent` off (`allowstreamlocalforwarding yes` = sshd default); `build-public-page markus` `n` → `cancelled` exit 1; `cdb-fixture /tmp/cdbtest` (symlink → `/etc`) → `usage:` exit 1, nothing written; `man unbound.conf` `private-address` shows no default-list line under the directive.
- Unverified: dnsdist behavior on a bad cert pair (verify runs at the next `sync-dnsdist-cert`, Sunday cron).

**Execution Rules**: one task per the owner's approval; implementation in a new session per complexity 5/10.

**Current Status / TODOs**:
- [x] Plan approved, work-log line written
- [x] Implement + tests + docs per plan
- [x] `npm run check` green
- [x] Change review (#1: 4 low fixed; #2 clean)
- [x] Commit + push (`e5cb362`)
- [x] Fill roadmap `<hash>` with the commit
- [x] Owner server tests after push (plan steps 1-17, all passed)
- [x] Finalize

**Blockers**: None
**Files Modified**: `core/store/db.ts`, `core/profiles/lifecycle.ts`, `core/accounts/lifecycle.ts`, `core/users/lifecycle.ts`, `core/users/own-domains.ts`, `core/dnsdist/dnsdist.ts`, `core/system/restore.ts`, `core/system/command-list.ts`, `commands/system/build-public-page.ts`, `commands/system/cdb-fixture.ts`, `server/deploy.ts`, `server/unbound/resolver.conf`, `server/ssh/10-no-password.conf`, 12 test files under `tests/`, `docs/ki/*` (7 modules + `conventions.md`), `docs/manual/01,02,05`, `docs/plans/roadmap.md`, `docs/work-log.md`
**Plan**: `.agents/plans/security-scan-fixes.md`
**Git Context**: `e5cb362` fix silent weak points in deletes, deploy, certs and configs

**Verification Status**: Verified - No Issues
**Pushed**: Yes (`e5cb362`)
**Deployed**: Yes (`e5cb362` — owner `sudo deploy` output `deployed e5cb362`)
**Status**: Done

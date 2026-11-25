## [2026-11-25 10:32] [nxd] [main] G security-scan fixes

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
- Verified: change review #2 no findings (round 1's 4 lows fixed in-file).
- Unverified (owner checks on mini listed in the plan): unbound `private-address` defaults, dnsdist behavior on a bad cert pair, `sshd -T` effective forwarding/kbdinteractive.

**Execution Rules**: one task per the owner's approval; implementation in a new session per complexity 5/10.

**Current Status / TODOs**:
- [x] Plan approved, work-log line written
- [x] Implement + tests + docs per plan
- [x] `npm run check` green
- [x] Change review (#1: 4 low fixed; #2 clean)
- [ ] Commit + push
- [ ] Fill roadmap `<hash>` with the commit
- [ ] Owner server tests after push (plan steps 1-17)

**Blockers**: None
**Files Modified**: `core/store/db.ts`, `core/profiles/lifecycle.ts`, `core/accounts/lifecycle.ts`, `core/users/lifecycle.ts`, `core/users/own-domains.ts`, `core/dnsdist/dnsdist.ts`, `core/system/restore.ts`, `core/system/command-list.ts`, `commands/system/build-public-page.ts`, `commands/system/cdb-fixture.ts`, `server/deploy.ts`, `server/unbound/resolver.conf`, `server/ssh/10-no-password.conf`, 12 test files under `tests/`, `docs/ki/*` (7 modules + `conventions.md`), `docs/manual/01,02,05`, `docs/plans/roadmap.md`, `docs/work-log.md`
**Plan**: `.agents/plans/security-scan-fixes.md`
**Git Context**: uncommitted working-tree changes on `main` (base `8292192`)

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: Not needed (nothing changed yet)
**Status**: In progress

## [2026-11-25 09:32] [nxd] [main] F4 server config + docs

**Objective & Rationale**: Security-scan third pass (`.agents/reports/security-scan-findings.md`), task F4 of 4 (roadmap 4e): dnsdist request-path `parseRec` unbounded on corrupt `users.cdb`, `@prof` downloads missing the security header set, thin systemd sandboxing on caddy/dnsdist, unbound `use-caps-for-id` off, 16-hex credentials; plus doc updates and a work-log-archive real-name scrub.

**Implementation Plan Summary**:
- `dnsdist.conf`: `lstr()` bounds checks → nil → `DNSAction.Refused`; call wrapped in `pcall` like the response path.
- `Caddyfile @prof`: public-page `header {}` set; `p-[0-9a-f]{16,32}` regex; systemd drop-ins gain sandbox flags (+`PrivateTmp`/`LimitNOFILE=16384` caddy); unbound `use-caps-for-id: yes`.
- `randomBytes(16)` → 32-hex sni/dl; validators accept 16|32; tests updated; KIs/manual (Finnish) synced; `minna`/`ilse` scrubbed from the archive → `user2`/`user3`.

**Walkthrough Summary**:
- Plan approved 2026-11-25, not started: plan review #2 clean; owner "Server checks before F4" passed on mini (`ufw`: SSH LAN/VPN only; `unbound-checkconf -o module-config` → `validator iterator`; `systemctl cat dnsdist` → `AmbientCapabilities=CAP_NET_BIND_SERVICE`).
- Implemented per plan (three parallel chunks: server config, code+tests, docs); `npm run check` green.
- Plan deviation: `docs/manual/06-technologies.md` "check" item found stale `<16 hex>` text → updated.
- Change review #1: 1 low (stale `-hex 8` in `lifecycle.ts:149` comment — fixed); #2 clean.
- Owner server tests: 12/13 passed as written — step 2 (`file-check` diff) was superseded by the deploy's own "files that differ" list (exact expected set); step 11 expected `42|34`, actual `43|34` (plan miscounted `dns.nxd.fi` = 10 chars — 32 hex + `.` + domain is correct).

**Evidence**:
- Verified: `npm run check` — tsc/eslint/prettier clean, 648/648 tests (this session).
- Verified: change review #2 clean.
- Verified: `grep -i 'minna\|ilse' docs/work-log-archive/` → zero hits.
- Verified: owner `deploy` output `deployed 0ad0efa`; `file-check accept` → `baseline saved: 313 entries`; `check` all rows OK (this session).
- Verified: owner server steps — `dig` :53 + :5335 IPs, `systemctl show` flags on both units (dnsdist list merged with the packaged unit's `AF_NETLINK`/`AF_XDP`), caddy UDP :443 bound, `200` + full header set on 16-hex and 32-hex paths, `add-profile` 32-hex sni/dl, sqlite `43|34`, `del-profile` + `check` OK.

**Execution Rules**: dnsdist's effective `RestrictAddressFamilies` is the union with the packaged unit (adds `AF_NETLINK`/`AF_XDP`) — our drop-in line is redundant there but harmless.

**Current Status / TODOs**:
- [x] Plan approved, work-log line written
- [x] Implement + tests + docs per plan
- [x] `npm run check` green
- [x] Change reviews clean (#2 no findings)
- [x] Commit + push (`0ad0efa`)
- [x] Owner server tests after push (passed on `0ad0efa`)
- [x] Finalize

**Blockers**: None
**Files Modified**: `core/pure/validate.ts`, `core/profiles/lifecycle.ts`, `server/dnsdist/dnsdist.conf`, `server/caddy/Caddyfile`, `server/systemd/caddy.service.d/hardening.conf`, `server/systemd/dnsdist.service.d/hardening.conf`, `server/unbound/resolver.conf`, `tests/core/pure/validate.test.ts`, `tests/core/profiles/lifecycle.test.ts`, `tests/core/users/lifecycle.test.ts`, `tests/commands/users/add-profile.test.ts`, `tests/commands/users/rotate-dot-name.test.ts`, `tests/commands/users/rotate-download-path.test.ts`, `docs/ki/conventions.md`, `docs/ki/core/01-shared-core.md`, `docs/ki/server/01-architecture-and-flow.md`, `docs/ki/server/02-profiles-and-filtering.md`, `docs/ki/server/03-security-and-networking.md`, `docs/ki/server/04-operations-and-deploy.md`, `docs/manual/01-manual.md`, `docs/manual/02-reference.md`, `docs/manual/06-technologies.md`, `docs/plans/roadmap.md`, `docs/work-log-archive/2026-10.md`, `docs/work-log-archive/2026-11.md`, `docs/work-log.md`
**Plan**: `.agents/plans/f4-server-config-docs.md`
**Git Context**: `0ad0efa` fix silent weak points in server config and credentials

**Verification Status**: Verified - No Issues
**Pushed**: Yes (0ad0efa)
**Deployed**: Yes (0ad0efa)
**Status**: Done

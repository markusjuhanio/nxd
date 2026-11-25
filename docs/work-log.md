## [2026-11-25 09:32] [nxd] [main] F4 server config + docs

**Objective & Rationale**: Security-scan third pass (`.agents/reports/security-scan-findings.md`), task F4 of 4 (roadmap 4e): dnsdist request-path `parseRec` unbounded on corrupt `users.cdb`, `@prof` downloads missing the security header set, thin systemd sandboxing on caddy/dnsdist, unbound `use-caps-for-id` off, 16-hex credentials; plus doc updates and a work-log-archive real-name scrub.

**Implementation Plan Summary**:
- `dnsdist.conf`: `lstr()` bounds checks → nil → `DNSAction.Refused`; call wrapped in `pcall` like the response path.
- `Caddyfile @prof`: public-page `header {}` set; `p-[0-9a-f]{16,32}` regex; systemd drop-ins gain sandbox flags (+`PrivateTmp`/`LimitNOFILE=16384` caddy); unbound `use-caps-for-id: yes`.
- `randomBytes(16)` → 32-hex sni/dl; validators accept 16|32; tests updated; KIs/manual (Finnish) synced; `minna`/`ilse` scrubbed from the archive → `user2`/`user3`.

**Walkthrough Summary**:
- Plan approved 2026-11-25, not started: [`.agents/plans/f4-server-config-docs.md`](file:///Users/markus/nxd/.agents/plans/f4-server-config-docs.md) — plan review #2 clean; owner "Server checks before F4" passed on mini (`ufw`: SSH LAN/VPN only; `unbound-checkconf -o module-config` → `validator iterator`; `systemctl cat dnsdist` → `AmbientCapabilities=CAP_NET_BIND_SERVICE`).
- Implemented per plan (three parallel chunks: server config, code+tests, docs); `npm run check` green.
- Plan deviation: `docs/manual/06-technologies.md` "check" item found stale `<16 hex>` text → updated (plan file updated).
- Change review #1: 1 low (stale `-hex 8` in `lifecycle.ts:149` comment — fixed); #2 clean.

**Evidence**:
- Verified: `npm run check` — tsc/eslint/prettier clean, 648/648 tests (this session).
- Verified: change review #2 clean (`.agents/reports/verification-findings.md`).
- Verified: `grep -i 'minna\|ilse' docs/work-log-archive/` → zero hits.
- Unverified: `dnsdist.conf`/`Caddyfile` behavior — no local linters; deploy's config linters + owner test steps verify on mini.

**Execution Rules**: deploy restarts caddy, dnsdist and unbound (short DNS pause); owner test steps 1-13 in the plan, all after push on mini; roadmap F4 line gains the commit ref at finalize.

**Current Status / TODOs**:
- [x] Plan approved, work-log line written
- [x] Implement + tests + docs per plan
- [x] `npm run check` green
- [x] Change reviews clean (#2 no findings)
- [ ] Commit + push
- [ ] Owner server tests after push (plan steps 1-13)
- [ ] Finalize

**Blockers**: None
**Files Modified**: `core/pure/validate.ts`, `core/profiles/lifecycle.ts`, `server/dnsdist/dnsdist.conf`, `server/caddy/Caddyfile`, `server/systemd/caddy.service.d/hardening.conf`, `server/systemd/dnsdist.service.d/hardening.conf`, `server/unbound/resolver.conf`, `tests/core/pure/validate.test.ts`, `tests/core/profiles/lifecycle.test.ts`, `tests/core/users/lifecycle.test.ts`, `tests/commands/users/add-profile.test.ts`, `tests/commands/users/rotate-dot-name.test.ts`, `tests/commands/users/rotate-download-path.test.ts`, `docs/ki/conventions.md`, `docs/ki/core/01-shared-core.md`, `docs/ki/server/01-architecture-and-flow.md`, `docs/ki/server/02-profiles-and-filtering.md`, `docs/ki/server/03-security-and-networking.md`, `docs/ki/server/04-operations-and-deploy.md`, `docs/manual/01-manual.md`, `docs/manual/02-reference.md`, `docs/manual/06-technologies.md`, `docs/plans/roadmap.md`, `docs/work-log-archive/2026-10.md`, `docs/work-log-archive/2026-11.md`, `docs/work-log.md`
**Plan**: `.agents/plans/f4-server-config-docs.md`
**Git Context**: none yet

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

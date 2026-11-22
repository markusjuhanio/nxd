## [2026-11-22 22:40] [nxd] [main] DoH upstream: pooled h2c, drop public :8443

**Objective & Rationale**: `keepalive off` on the Caddy→dnsdist DoH hop costs ~100 ms/query (owner measured `:443` 102–115 ms vs `:8443` 3–4 ms); owner decided to retire `:8443` entirely (no client uses it).

**Plan**: `.agents/plans/2026-11-22-doh-upstream-h2c.md` — approved.

**Implementation Plan Summary**:
- Caddy's `*.{$DOMAIN}` `/dns-query` route proxies pooled h2c to `127.0.0.1:8053` and copies the client SNI into `x-nxd-sni` (`header_up`); dnsdist reads `x-nxd-sni` for DoH (proto 5), TLS SNI stays DoT (proto 4) — the proven pre-4f shape.
- Public `:8443` removed: `addDOHLocal` rebinds loopback with `nil` cert + `keepIncomingHeaders`; `8443` dropped from ufw v4/v6 port lists, `EXPECTED` listeners, port filters and all docs.

**Walkthrough Summary**:
- FFI header read verified against `git show 9a17df8~1` (identical `dnsdist_ffi_dnsquestion_get_http_headers` loop, `X-Orig-Path`→`x-nxd-sni`); `~` sentinel → REFUSED on missing credential; `header_up` replaces client-sent values so no spoofing.
- Finnish manuals rewritten by a worker subagent (~40 stale `:8443`/`tls_server_name` mentions across 6 files); KI docs updated in place.
- Change review ran 6 rounds — 9 low doc findings fixed (Finnish grammar, truncated excerpt, stale pipeline/monitoring text, missing port-table row); round 6 clean.

**Evidence**:
- Verified: local `npm run check` green (typecheck, eslint, prettier, 562/562 tests); FFI/call shapes identical to pre-4f production (`git show`); loopback egress passes `-o lo` before owner blocks — all file reads/command output this session.
- Unverified: end-to-end DoH on mini after deploy (h2c hop, credential path, latency) — owner steps in the plan.

**Execution Rules**: server deploy, `sudo deploy`/`file-check`/`ufw` are owner-run; router's WAN→8443 forward is owner cleanup.

**Current Status / TODOs**:
- [x] implement + local checks
- [x] change review (6 rounds, round 6 no findings)
- [ ] owner approval → commit + push
- [ ] owner: deploy + plan test steps on mini

**Blockers**: None

**Files Modified**: `server/caddy/Caddyfile`, `server/dnsdist/dnsdist.conf`, `server/ufw/before{,6}.rules`, `core/pure/doh.ts`, `core/checks/{ports,probes}.ts`, `core/system/live.ts`, `tests/core/{checks/{ports,probes},system/live}.test.ts`, `README.md`, `docs/ki/**`, `docs/manual/01–06`
**Plan**: `.agents/plans/2026-11-22-doh-upstream-h2c.md`
**Git Context**: uncommitted on `main` (27 files)

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-11-22 22:02] [nxd] [main] DoH USAGE row restored + caddy-out reply noise silenced

**Objective & Rationale**: `check` USAGE lost its `DoH` row at 4f (the old source was DoH lines in Caddy's access.log, gone since DoH moved to dnsdist), and `caddy-out` warned constantly — the owner kernel log showed the hits were almost all caddy's reply packets to hairpinned LAN clients (out-of-window Go keepalives → ctstate INVALID → miss the ESTABLISHED accept), plus two real TCP 80 SYNs (OCSP).

**Implementation Plan Summary**:
- dnsdist counts DoH queries per minute in the shared Lua state (`nxddoh` tag in the proto==5 FFI branch → `dohHit()` in rule 8) and `maintenance()` dumps `last=` + `<minute-epoch>=<count>` to `/run/dnsdist/doh` every 10 s (tmp+`os.rename`, pruned to 1440 min).
- `check` sums the buckets inside its report window (`ctx.dnsdistDoh`, `last=0`/missing → `never`) — the pre-4f row text restored verbatim.
- ufw accepts replies on service ports before the owner blocks (`tcp ! --syn --sports 53,80,443,853,8443`; `udp ctstate ESTABLISHED,INVALID --sports 53,443`) — `! --syn`/ctstate guards keep a bound port from opening new egress — and caddy gains `tcp --dport 80` (OCSP; owner-approved in the plan).

**Walkthrough Summary**:
- Plan review #1: 9 findings (3 medium: `! --syn`/ctstate guards vs a bound-port egress hole, sudo for `/run/dnsdist` read, missed doc spots) all fixed; #2: 2 low (iptables -S renders `--syn` as `--tcp-flags`, manual `Lokit` lists) fixed.
- Change review #1: 2 low findings (KI gaps: `Maintenance()` bullet + dnsdist Sandboxing row) fixed; #2 clean; gate marked.
- `npm run check` 562/562, lint+typecheck+prettier green.

**Evidence**:
- Verified: bucket sum honors `since.sinceSec` floor + `last=0`→null — new tests in `check.test.ts`/`check-all.test.ts` pass; writer↔reader format checked by the verifier against `dnsdist.conf:233-242`.
- Verified: `! --syn`/`ctstate` guards pass replies but no new outbound SYN/NEW flow — verifier trace of `before.rules:43-44`, `before6.rules:38-39`.
- Verified on mini: owner output `deployed 3d8d88b`; `iptables -S` shows both sports accepts above the owner blocks + `--dport 80` in the caddy block; `/run/dnsdist/doh` has `last=` + minute buckets; `check` shows `DoH · 32 req · last 0min ago`; fresh 30-min kernel window `CADDY-OUT` count `0`.

**Current Status / TODOs**:
- [x] implement + local checks
- [x] change review (clean, gate marked) + work-log entry
- [x] owner approval → commit + push (`3d8d88b`)
- [x] owner: deploy on mini (`deployed 3d8d88b`)
- [x] owner: plan steps 1-4 on mini — all pass

**Blockers**: None

**Files Modified**: `server/dnsdist/dnsdist.conf`, `server/ufw/before.rules`, `server/ufw/before6.rules`, `core/runtime/context.ts`, `core/checks/check.ts`, `commands/checks/check-all.ts`, `tests/helpers.ts`, `tests/core/checks/check.test.ts`, `tests/commands/checks/check-all.test.ts`, `docs/ki/{conventions,server/README,server/01-architecture-and-flow,server/03-security-and-networking,server/05-monitoring-and-cli}.md`, `docs/manual/{01-manual,02-reference,03-troubleshooting,04-incident,06-technologies}.md`, `docs/work-log.md`
**Plan**: `.agents/plans/2026-11-22-doh-usage-egress.md`
**Git Context**: `3d8d88b` restore doh row and limit caddy-out to real egress attempts
**Verification Status**: Verified - No Issues
**Pushed**: Yes (3d8d88b)
**Deployed**: Yes (3d8d88b)
**Status**: Done

## [2026-11-22 21:13] [nxd] [main] Lists row shows unique blocklist.cdb names

**Objective & Rationale**: owner chose "Show unique only" — the `Lists` row `domains` (raw Σ `name_count` ≈ 4.9M, duplicates counted per list) becomes the live `current/blocklist.cdb` record count (≈3.0M), read from its 2048-byte header via new `cdbRecordCount` (`Σ(len >> 1)`).

**Plan**: `.agents/plans/2026-11-22-lists-unique-domains.md` — approved, same session (Size: small).

**Walkthrough Summary**:
- `cdbRecordCount(path)` added to `core/cdb/read.ts`: header-only, validates size + table bounds, `null` on missing/short/invalid.
- `listsStatus.domains` is now `number | null` from `current/blocklist.cdb`; `listsRowText` drops the `M domains` segment when null (no misleading `0.0M`).
- Tests cover count/empty/missing/corrupt cdb and the null/present row text; KI modules + Finnish manual updated.
- Change review #1: 1 low (stale test comment, fixed); #2 clean; gate marked.

**Evidence**:
- Verified: header math `Σ(len >> 1)` = record count — reproduced on a generated 50k-record cdb this session + reviewer repro; `npm run check` 560/560, lint+typecheck+prettier green.
- Verified: mini deploy + plan steps — owner output `deployed 1c9542c`; `Lists · 0h ago · 3.0M domains · fetch 15/15`; `blocklist.cdb: 2993137 names` rounds to the same 3.0M.

**Current Status / TODOs**:
- [x] implement + local checks
- [x] change review (clean, gate marked)
- [x] owner approval → commit + push (`1c9542c`)
- [x] owner: deployed on mini, all 3 plan steps pass

**Blockers**: None

**Files Modified**: `core/cdb/read.ts`, `core/checks/lists.ts`, `tests/core/cdb/read.test.ts`, `tests/core/checks/{lists,check}.test.ts`, `tests/commands/checks/{check-all,check-details}.test.ts`, `docs/ki/{conventions,core/01-shared-core,server/05-monitoring-and-cli}.md`, `docs/manual/03-troubleshooting.md`, `docs/work-log.md`
**Plan**: `.agents/plans/2026-11-22-lists-unique-domains.md`
**Git Context**: `1c9542c` show unique blocklist.cdb count in lists row
**Verification Status**: Verified - No Issues
**Pushed**: Yes (1c9542c)
**Deployed**: Yes (1c9542c)
**Status**: Done

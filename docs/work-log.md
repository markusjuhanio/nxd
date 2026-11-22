## [2026-11-23 00:10] [nxd] [main] 4d final base check — workaround scan recorded

**Objective & Rationale**: roadmap 4d — `scan-workarounds` over the whole repo on the finished base; report results and open items into the work order.

**Implementation Plan Summary**:
- Report: `.agents/reports/workarounds-2026-11-22-base-check.md` (findings W1–W23, choices D1–D5, tasks P1–P7, server checks). Reviewed in place (5 rounds, clean); report-only, no code changed.
- Roadmap `## 4d` marked done; owner decisions recorded: D1 shared job-status record, D3 exit 1 everywhere, D5 remove deleted-file cites; D2 decided later the same session (store table), D4 (next deploy reruns failed actions). Task list runs next: P1→P4→P5→P3→P2→P6 then D1–D5, before items 4e/5/6; P7 (`profiles.path`) stays pending owner review.

**Evidence**:
- Verified: `git grep`/`grep -r` counts (432 `.sh:NN` cites), file:line re-reads for the Verified-tagged findings; review reports `review-4d-base-check{,-r2,-r3,-r4,-r5}.md` (r1: 5 findings fixed; r2–r5: 1 low + clean).
- Survey-sourced findings carry the scan passes' cites (marked in the report); six server checks deferred to the owner (list in the report and roadmap).

**Current Status / TODOs**:
- [x] scan + report
- [x] owner decisions recorded (D1–D5)
- [x] tasks in roadmap, committed + pushed (`5dd7d51`)
- [ ] owner: the six server checks when convenient (report "Server checks" list)
- [ ] owner: P7 `profiles.path` decision (keep vestigial vs drop column)

**Blockers**: None

**Files Modified**: `docs/plans/roadmap.md`
**Git Context**: `5dd7d51` record 4d base-check results and tasks in roadmap
**Verification Status**: Verified - No Issues
**Pushed**: Yes (5dd7d51)
**Deployed**: Not needed (docs only)
**Status**: Done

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
- Verified: `npm run check` green (562/562); FFI/call shapes identical to pre-4f production (`git show`); owner outputs — `deployed 33a006d`, `file-check accept` 305 entries, `check` all OK (DoH test, Listening, unbound), `ss` shows zero `:8443` listeners; direct h2c `:8053` + `x-nxd-sni` → `200` in 0.0117 s (header credential proven); `:443` split `tls 0.137 / total−tls ~8 ms` — post-handshake path ~8 ms; dnsspeedtest.online real-world AVG ~36 ms (`.fi`) / 55 ms mixed (was 200–300 ms); router `8443` forward removed by owner.
- Note: the plan's step-5 curl expectation (~0.01) was miscalibrated — it measured a fresh client-side ML-KEM TLS handshake (~137 ms on the Atom) per run; real clients amortize it via keep-alive.

**Execution Rules**: server deploy, `sudo deploy`/`file-check`/`ufw` are owner-run; router's WAN→8443 forward is owner cleanup.

**Current Status / TODOs**:
- [x] implement + local checks
- [x] change review (6 rounds, round 6 no findings)
- [x] owner approval → commit `33a006d` + push
- [x] owner: deploy + plan test steps on mini (all 6 passed)

**Blockers**: None

**Files Modified**: `server/caddy/Caddyfile`, `server/dnsdist/dnsdist.conf`, `server/ufw/before{,6}.rules`, `core/pure/doh.ts`, `core/checks/{ports,probes}.ts`, `core/system/live.ts`, `tests/core/{checks/{ports,probes},system/live}.test.ts`, `README.md`, `docs/ki/**`, `docs/manual/01–06`
**Plan**: `.agents/plans/2026-11-22-doh-upstream-h2c.md`
**Git Context**: `33a006d` pool doh upstream over h2c and retire the :8443 listener

**Verification Status**: Verified - No Issues
**Pushed**: Yes (33a006d)
**Deployed**: Yes (33a006d — `deployed 33a006d`, owner output)
**Status**: Done

## [2026-11-22 17:40] [nxd] [main] color debug-log output by result — done

**Objective & Rationale**: Owner request — `debug-log` colors each line by result like `live` does (red blocked, green allowed, etc.).

**Implementation Plan Summary**:
- Plan `.agents/plans/2026-11-22-debug-log-colors.md` — owner approved 2026-11-22, `Size: small` (plan review skipped, agent self-checked). Design: `colorDebugLine` in `core/dnsdist/debug.ts` maps the result field (`ok`/`blocked (…)`/`safesearch`/`refused (limit)`, written by dnsdist.conf `debugLog`) to the `live` palette; `commands/checks/debug-log.ts` applies it only when `io.tty` (pipes stay plain).

**Walkthrough Summary**:
- Implemented per plan: `colorDebugLine` (`readFields(line, 5)[4]` → ok 32 / `blocked (` 31 / `safesearch` 33 / `refused (limit)` 35, anything else unchanged) + the `io.tty === true` gate in `debug-log`'s `onLine`; tests via one worker, docs via another (KI-05 row `dbgWrite`→`debugLog` + tty colors, KI-core-01 module row, conventions.md checklist coupling line, one Finnish manual sentence).
- Committed `5c08fe3` + pushed; owner ran all `after push` steps on mini — all passed. During testing `check` flagged `adblock`: the bare `doubleclick.net` apex is no longer in the ads lists (only `||*.doubleclick.net^` subdomains) while the probe still used it — owner fixed the probe domain to `ad2.doubleclick.net` in own commit `a7dc2dd` (probes.ts + KI-05 row), `check` → `ads blocked`.
- `debug-log` colors proven byte-level on mini via `script|cat -v`: `ok` → `ESC[32m`, `blocked (ads)` → `ESC[31m`, the malformed `1893` line and the header plain; owner saw red blocked lines — the terminal renders code 32 yellowish (theme, same as `live`).

**Evidence**:
- Verified: `npm run check` green — tsc, eslint, prettier, `node --test tests/` 557/557 (was 555; +2 new tests).
- Verified: change review #1 → no findings (`.agents/reports/verification-findings.md`); the reviewer reproduced `node --test tests/` 557/557 in a temp copy.
- Verified: owner `after push` steps on mini all passed — `deploy` → `deployed 5c08fe3`; `file-check accept` → `baseline saved: 304 entries`, `check` → `Files · OK`; `debug-user` on → `debug on: nxd_markus until 17:39`, later `until 17:46`, off → `debug off: nxd_markus, log deleted`; digs logged `blocked (ads)`/`ok`; `debug-log` escapes `^[[32m`/`^[[31m` via `sudo script -qec "timeout 3 debug-log nxd_markus" /dev/null | cat -v` — owner-pasted output this session.
- Verified: plan claims — file reads this session (`dnsdist.conf:71-88,520-591`, `debug-log.ts`, `live.ts`, `cli.ts:24-36`, `format.ts:171`, `helpers.ts:631-649`, `context.ts:98-118`, KIs + manuals).

**Execution Rules**: none — task done.

**Current Status / TODOs**:
- [x] Plan written, `check-plan.sh` ok, owner approved
- [x] Implement per the plan — `npm run check` green (557/557), change review #1 clean
- [x] Commit `5c08fe3` + push (owner also committed+pushed probe fix `a7dc2dd`)
- [x] Owner `after push` steps on mini — all 7 passed
- [x] Finalize: work-log done, plan + scratch deleted

**Blockers**: none

**Files Modified**: `core/dnsdist/debug.ts`, `commands/checks/debug-log.ts`, `tests/core/dnsdist/debug.test.ts`, `tests/commands/checks/debug-log.test.ts`, `docs/ki/{conventions.md,core/01-shared-core.md,server/05-monitoring-and-cli.md}`, `docs/manual/03-troubleshooting.md`, `docs/work-log.md` — committed `5c08fe3`
**Plan**: `.agents/plans/2026-11-22-debug-log-colors.md` (deleted at finalize — all test steps passed)
**Git Context**: `main` @ `a7dc2dd` `change ads doh probe test domain` (pushed; owner's own commit during testing) on `5c08fe3` `color debug-log output by result` (pushed) + finalize commit

**Verification Status**: Verified - No Issues (change review #1; owner server steps passed)
**Pushed**: Yes (`5c08fe3`, `a7dc2dd`)
**Deployed**: Yes (`5c08fe3` — owner `deploy` output `deployed 5c08fe3`; `a7dc2dd` probe fix live on mini — `check` 17:35 `ads blocked`)
**Status**: Done

## [2026-11-22 14:11] [nxd] [main] roadmap 4f DoH to dnsdist — implemented, review clean

**Objective & Rationale**: Roadmap 4f — move DoH TLS termination from Caddy to dnsdist so DoH and DoT end TLS in the same component; pulls forward the deferred "DoH: keep Caddy in front" question from the target-architecture decision.

**Implementation Plan Summary**:
- Plan `.agents/plans/2026-11-22-doh-to-dnsdist.md` — approved by owner 2026-11-22 (2 plan-review rounds, round 2 clean). Design: dnsdist `addDOHLocal` on `0.0.0.0:8443` with the synced wildcard cert; credential = the profile's DoT SNI (already a users.cdb key); DoH URL `https://<sni>:8443/dns-query`; `rotate-doh-path` deleted, `rotate-dot-name` re-renders; Caddy keeps :443 for page/downloads/ACME/h3; DoH request telemetry + DoH3 dropped (documented losses); ufw + router get a 8443 forward; all profiles re-issued via `update-all-profiles`.

**Walkthrough Summary**:
- dnsdist: `P.doh` → `0.0.0.0:8443`; `addDOHLocal(P.doh, crt, key, {"/dns-query"}, {enableProxyProtocol=false})`; the credential FFI action reads SNI for proto 4 (DoT) and 5 (DoH) — the `X-Orig-Path` walk deleted.
- Caddy: `@doh` handler removed; `:443` keeps page/profile-downloads/ACME/HTTP3, `:853` DoT passthrough unchanged; old `/dns-*` paths hit the catch-all abort.
- Core: new `core/pure/doh.ts` (`DOH_HTTPS_PORT`/`DOH_PATH`/`dohUrl`) is the single URL definition; mobileconfig `ServerURL` = `dohUrl(row.sni)`; `users.cdb` keys = lowercase SNI + `u/` alias only; `decide.ts` SNI-only; `setProfileField`/`rotateField` narrowed to `dl|sni`; `path` column vestigial but still written.
- Commands: `rotate-doh-path` deleted (command + `server/links` + LIST + tests); `rotate-dot-name` re-renders the mobileconfig and prints the updated-profile lines; `live [seconds]` arg removed (dead with the DoH bucket); `show-profile`/`check-all`/`check-details` print the new shapes; DoH Caddy-log telemetry removed from check/details/live (all access-log lines = WEB now).
- Probes/ports: `dohProbe` → `127.0.0.1:8443` with SNI as servername+Host; `EXPECTED` drops `tcp/8053`; ufw connlimit/hashlimit multiports gain 8443 (v4+v6); `ports.ts`/`live.ts` FW filters include 8443.
- Tests + docs via two background subagents (20 test files; KI + conventions coupling lines + decision addendum + Finnish manuals + README).
- Review: verify-changes rounds 1–4 found 14 low/style findings (dead `live` arg, stale KI command lists, port lists missing 8443, Finnish typos, comment wording) — all fixed; round 5 clean.

**Evidence**:
- Verified: `npm run check` green — tsc, eslint, prettier, `node --test tests/` 552/552 (was 554 before the change; −2 rotate-doh-path, −1 live-command test).
- Verified: change review #1 → 8 findings, #2 → 5, #3 → 1, #4 → 3, #5 → no findings (`.agents/reports/verification-findings.md`).
- Unverified: dnsdist actually serving DoH on :8443, SNI-over-DoH on the installed build, device profile reinstall — owner `after push` steps on mini (deploy → update-all-profiles → file-check accept + check → nc → phone reinstall).

**Execution Rules**: plan `.agents/plans/2026-11-22-doh-to-dnsdist.md`; all owner test steps `after push` on mini (ufw allow + router forward before deploy, then deploy → update-all-profiles → file-check accept + check → nc + phone reinstall); hard cutover — devices lose DoH until profiles are reinstalled (kids has no failover).

**Current Status / TODOs**:
- [x] Plan written, `check-plan.sh` ok, 2 plan-review rounds clean, owner approved
- [x] Implement per the plan — `npm run check` green (552/552), change reviews #1–#5 clean
- [ ] Commit + push (message via create-commit-msg, owner-approved)
- [ ] Owner `after push` steps on mini — ufw 8443 + router forward, deploy, update-all-profiles, file-check accept + check, nc, phone reinstall
- [ ] Finalize: roadmap 4f marked done, work-log done, plan deleted

**Blockers**: none

**Files Modified**: `server/{dnsdist/dnsdist.conf,caddy/Caddyfile,ufw/before.rules,ufw/before6.rules,links}`, `core/pure/{doh.ts (new),format.ts}`, `core/profiles/{lifecycle,mobileconfig,profiles}.ts`, `core/cdb/decide.ts`, `core/users/{users,users-cdb}.ts`, `core/store/db.ts`, `core/checks/{check,details,ports,probes}.ts`, `core/system/{build-public-page,commands,live}.ts`, `core/runtime/context.ts`, `commands/users/{rotate-dot-name,show-profile}.ts`, `commands/users/rotate-doh-path.ts` (deleted), `commands/checks/{check-all,check-details}.ts`, `commands/system/live.ts`, `tests/` (20 files + 3 deletions), `README.md`, `docs/ki/**`, `docs/manual/*.md`, `docs/plans/{roadmap,decisions/2026-11-20-target-architecture}.md`, `docs/work-log.md` — uncommitted
**Plan**: `.agents/plans/2026-11-22-doh-to-dnsdist.md`
**Git Context**: `main` @ `354b3f6` + uncommitted 4f change set

**Verification Status**: Verified - No Issues (change reviews #1–#5, round 5 clean)
**Pushed**: No
**Deployed**: No
**Status**: In progress

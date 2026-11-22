## [2026-11-22 19:16] [nxd] [main] roadmap 4c fallback resolver — deployed; DoT probe fix pending commit

**Objective & Rationale**: Roadmap 4c — dnsdist falls back to DNS4EU `86.54.11.1` only when unbound does not answer; blocking stays on during fallback; `check` warns loudly while the fallback is in use.

**Implementation Plan Summary**:
- Plan `.agents/plans/2026-11-22-fallback-resolver.md` — owner approved 2026-11-22 after 1 plan-review round (1 major + 3 minor findings, all fixed; plan not marked small → implementation in a new session). Design: dnsdist `firstAvailable` + `order` native failover (unbound order 1, dns4eu order 2; dns4eu health check every 10 s, `mustResolve`, `maxCheckFailures=2`, `rise=2`); `maintenance()` dumps `getServers()` states to `/run/dnsdist/upstream`; `check` parses it → `Resolver` row + `fallback`/`fallback-down` warns; `ufw/before.rules` gains the only `_dnsdist` WAN exception (`86.54.11.1` UDP+TCP 53); `before6.rules` untouched.

**Walkthrough Summary**:
- Plan written, `check-plan.sh` ok; plan review round 1 found 4 findings — `sudo` missing on the `/run/dnsdist/upstream` read (dir is `_dnsdist` 0750), the unbound-stop test also trips the `services` warn, owner wording used dnsdist-internal names, stale-file gap undocumented — all fixed, re-check ok. Owner approved 2026-11-22.
- Implemented per plan: `dnsdist.conf` gains the `dns4eu` backend (`86.54.11.1`, `order=2`, health check every 10 s, `mustResolve`) + `setServerPolicy(firstAvailable)`; `maintenance()` writes `name=up|down` lines to `/run/dnsdist/upstream` via tmp+`os.rename`, only when the text changes; `ufw/before.rules` accepts `_dnsdist` → `86.54.11.1` UDP+TCP 53 before the egress LOG/REJECT pair; `before6.rules` untouched.
- `check` parses the state file into `{active, fallback}` (`core/checks/check.ts`), pushes `fallback`/`fallback-down` network warns, and `check-all.ts` renders a `Resolver` row (`unbound`/`FALLBACK dns4eu`/`DOWN`/`unknown`, ` · fallback down` suffix); `context.ts`/`tests/helpers.ts` carry the `dnsdistUpstream` path.
- Tests: upstream state matrix + warn assertions in `check.test.ts`, `Resolver` row/header rendering in `check-all.test.ts`. Docs via two background workers: KI modules + conventions coupling lines; Finnish manuals + `.agents/reports/owner-docs-manual.md`.
- Change review #1 found 4 low doc-wording findings (both-down `fallback` semantics in KI/manuals, 3 Finnish typos) — all fixed; review #2 clean.
- Committed `e0deb6d` (approved message), pushed to `origin/main`; owner deployed on mini and ran plan steps — upstream file shows both `up`, `Resolver · unbound`, fallback dig + DoH resolved while unbound was stopped.
- Owner testing exposed a DoT stall during fallback: tcpdump showed dnsdist forwards the check probe's minimal query over TCP and DNS4EU never answers; byte-diff vs a working query + controlled replays showed DNS4EU's TCP service drops EDNS-less queries while answering all EDNS/realistic client shapes (UDP answers regardless). A real-client-shaped EDNS query through the live DoT path resolved. Fix: `dot-test` probe query in `core/checks/probes.ts` now carries an EDNS OPT (AR=1) so it mirrors a real client; review #3 clean.

**Evidence**:
- Verified: `npm run check` green — typecheck, eslint, prettier, `node --test tests/` 559/559 (this session, after the probe fix too).
- Verified: change reviews — #1 4 low findings (fixed), #2 no findings, #3 no findings (probe fix); gate marked (`.agents/reports/verification-findings.md`).
- Verified on mini (owner output): deploy of `e0deb6d` ok; `/run/dnsdist/upstream` = `unbound=up`/`dns4eu=up`; `Resolver · unbound`; with unbound stopped, fallback UDP dig + DoH resolve and blocking returns `0.0.0.0`; tcpdump shows the DoT probe's EDNS-less query ignored by DNS4EU over TCP while an EDNS query through the same DoT path is answered.
- Noted: step-3 header showed `network CHECK dnsdist-out caddy-out` warns (kernel-journal hits inside the 24 h window) instead of the plan's `network OK` — unrelated to the resolver change, recorded as mostly-pass.
- Verified: dnsdist 2.1 Lua API against dnsdist.org docs — `newServer` params (`order`, `checkInterval`, `maxCheckFailures`, `rise`, `mustResolve`), `setServerPolicy(firstAvailable)`, `getServers()`/`Server:isUp()`/`getName()`; repo pins dnsdist-21 (`server/apt/dnsdist-21.list`).
- Unverified: dnsdist Lua syntax on the real daemon — `dnsdist --check-config` runs at deploy on mini (no dnsdist on the Mac); live failover is proven only by the owner's `after push` steps.
- Verified: plan review report `.agents/reports/plan-review-2026-11-22-fallback-resolver.md`.

**Execution Rules**: plan `.agents/plans/2026-11-22-fallback-resolver.md`; owner test steps are `after push` on mini (deploy → file-check accept → stop/start unbound → `check` warns) — 9 steps in the plan.

**Current Status / TODOs**:
- [x] Plan written, `check-plan.sh` ok, plan review round 1 findings fixed, owner approved
- [x] Implement per the plan — dnsdist.conf + before.rules + context/check/check-all + tests + docs
- [x] `npm run check` green (559/559), change review #2 clean, HANDOFF pending
- [x] Commit + push `e0deb6d`; owner deploy on mini done
- [~] Owner `after push` steps on mini — steps 1-7 pass/mostly-pass (dot-test false-fail explained by probe fix); steps 8-9 pending (start unbound, check clears, DNSDIST-OUT grep)
- [ ] Probe fix: commit pending owner-approved message, then push + owner deploy + re-verify `dot-test` on fallback
- [ ] Finalize: roadmap 4c marked done, work-log done, plan deleted

**Blockers**: none

**Files Modified**: `server/dnsdist/dnsdist.conf`, `server/ufw/before.rules`, `core/runtime/context.ts`, `core/checks/check.ts`, `core/checks/probes.ts`, `commands/checks/check-all.ts`, `tests/{helpers.ts,core/checks/check.test.ts,commands/checks/check-all.test.ts}`, `docs/ki/{conventions.md,core/01-shared-core.md,server/01-architecture-and-flow.md,server/03-security-and-networking.md,server/05-monitoring-and-cli.md,server/README.md}`, `docs/manual/{01-manual,02-reference,03-troubleshooting,06-technologies}.md`, `docs/work-log.md` (this entry)
**Plan**: `.agents/plans/2026-11-22-fallback-resolver.md`
**Git Context**: `main` @ `e0deb6d` + uncommitted `probes.ts` fix

**Verification Status**: Verified - No Issues (change review #3 clean; `.agents/reports/verification-findings.md`)
**Pushed**: `e0deb6d` on `origin/main`
**Deployed**: `e0deb6d` on mini (probe fix not yet)
**Status**: In progress

## [2026-11-22 18:00] [nxd] [main] roadmap 4c fallback — single DNS4EU IP; 4f log finalize

**Objective & Rationale**: Owner narrowed the 4c fallback-resolver decision (was DNS4EU protective pair `86.54.11.1`/`86.54.11.201`) to the single `86.54.11.1`; also finalized the stale 4f work-log entry.

**Implementation Plan Summary**:
- Docs-only: `docs/plans/roadmap.md`'s two resolver mentions updated to `86.54.11.1`; the pair stays recorded as the service's published addresses. No code — the fallback is not implemented yet (4c task pending).

**Walkthrough Summary**:
- Roadmap `:100` now reads DNS4EU `86.54.11.1` with a note that the owner narrowed the published pair to the single IP the same day; `:113` shorthand updated to match.
- 4f work-log entry (below) marked Done: TODOs checked, commits `9a17df8`/`336d86a`/`5298b91` + deploy recorded, the same-day Apple `:443` follow-up added to the walkthrough, stale "uncommitted / In progress" fields corrected; `.agents/plans/2026-11-22-doh-to-dnsdist.md` deleted at finalize.

**Evidence**:
- Verified: `docs/plans/roadmap.md:100,113` edited this session — file read after edit.
- Verified: DNS4EU protective variant publishes `86.54.11.1`/`86.54.11.201` as its redundant pair — joindns4.eu + proxies.sx (web, this session); no live DNS query.
- Verified: 4f commits pushed + deployed — `git log` this session; owner verification recorded in commit `50e7675`.

**Execution Rules**: none — docs-only.

**Current Status / TODOs**:
- [x] Roadmap resolver mentions narrowed to `86.54.11.1`
- [x] 4f work-log entry finalized, plan file deleted
- [x] Change review on the docs diff

**Blockers**: none

**Files Modified**: `docs/plans/roadmap.md`, `docs/work-log.md`; deleted `.agents/plans/2026-11-22-doh-to-dnsdist.md` (scratch)
**Plan**: None
**Git Context**: `main` @ `f26f422` + uncommitted docs change

**Verification Status**: Reviewed (docs) - no open findings
**Pushed**: With this commit
**Deployed**: Not needed
**Status**: Done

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
- Same-day follow-up (committed `5298b91`): Apple clients ignore the `:8443` in the DoH ServerURL and always dial `:443` → Caddy `:443` `/dns-query` route (GET/POST only, 64 KB cap, h2 `reverse_proxy` to `https://127.0.0.1:8443`, `tls_server_name` = client SNI, `keepalive off`); `dohUrl(sni)` is now the portless `https://<sni>/dns-query` — the `:443` path is canonical for all profile clients, `:8443` stays for explicit-port clients; a Caddy restart cleared stuck upstream dials after deploy; owner verified on iPhone, `check` green, `update-all-profiles` regenerated all 8 profiles portless.

**Evidence**:
- Verified: `npm run check` green — tsc, eslint, prettier, `node --test tests/` 552/552 (was 554 before the change; −2 rotate-doh-path, −1 live-command test).
- Verified: change review #1 → 8 findings, #2 → 5, #3 → 1, #4 → 3, #5 → no findings (`.agents/reports/verification-findings.md`).
- Verified: owner `after push` steps on mini passed — deploy (`5298b91`), `update-all-profiles` (8 profiles portless), `check` green, iPhone confirmed (owner output recorded in commit `50e7675`); direct `:8443` DoH + DoT verified earlier same day.

**Execution Rules**: plan `.agents/plans/2026-11-22-doh-to-dnsdist.md`; all owner test steps `after push` on mini (ufw allow + router forward before deploy, then deploy → update-all-profiles → file-check accept + check → nc + phone reinstall); hard cutover — devices lose DoH until profiles are reinstalled (kids has no failover).

**Current Status / TODOs**:
- [x] Plan written, `check-plan.sh` ok, 2 plan-review rounds clean, owner approved
- [x] Implement per the plan — `npm run check` green (552/552), change reviews #1–#5 clean
- [x] Commit + push — `9a17df8`, `336d86a`, `5298b91` (+ `50e7675` work-log)
- [x] Owner `after push` steps on mini — deploy, update-all-profiles, `check` green, iPhone verified
- [x] Finalize: roadmap 4f marked done, work-log done, plan deleted

**Blockers**: none

**Files Modified**: `server/{dnsdist/dnsdist.conf,caddy/Caddyfile,ufw/before.rules,ufw/before6.rules,links}`, `core/pure/{doh.ts (new),format.ts}`, `core/profiles/{lifecycle,mobileconfig,profiles}.ts`, `core/cdb/decide.ts`, `core/users/{users,users-cdb}.ts`, `core/store/db.ts`, `core/checks/{check,details,ports,probes}.ts`, `core/system/{build-public-page,commands,live}.ts`, `core/runtime/context.ts`, `commands/users/{rotate-dot-name,show-profile}.ts`, `commands/users/rotate-doh-path.ts` (deleted), `commands/checks/{check-all,check-details}.ts`, `commands/system/live.ts`, `tests/` (20 files + 3 deletions), `README.md`, `docs/ki/**`, `docs/manual/*.md`, `docs/plans/{roadmap,decisions/2026-11-20-target-architecture}.md`, `docs/work-log.md` — committed `9a17df8`/`336d86a`/`5298b91`
**Plan**: `.agents/plans/2026-11-22-doh-to-dnsdist.md` (deleted at finalize)
**Git Context**: `main` @ `f26f422`; 4f commits `9a17df8`, `336d86a`, `5298b91` pushed + deployed

**Verification Status**: Verified - No Issues (change reviews #1–#5 + #7–#9 clean; owner server/device steps passed)
**Pushed**: Yes (`5298b91`)
**Deployed**: Yes (`5298b91` on mini; later deploys include it)
**Status**: Done

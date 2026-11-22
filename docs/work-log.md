## [2026-11-22 15:15] [nxd] [main] roadmap 4f production fix — Apple DoH ignores :8443, Caddy :443 route restored

**Objective & Rationale**: Production incident after the roadmap 4f deploy — iPhone/macOS profiles broke DNS: Apple clients (iOS DNSSettings profiles, macOS `.mobileconfig`) ignore the port in the DoH ServerURL and always connect to `:443`, so the dnsdist-only `:8443` listener was unreachable for them. Fix: Caddy's `*.{$DOMAIN}` site routes `/dns-query` (GET/POST, 64 KB body cap) via h2 to dnsdist `:8443` with the client SNI as `tls_server_name`; dnsdist stays the DNS decision engine on both paths.

**Implementation Plan Summary**:
- Deployed commits `9a17df8` (move DoH termination to dnsdist) + `336d86a` (fix DoH probes for http2-only dnsdist).
- `server/caddy/Caddyfile` `*.{$DOMAIN}` block: `@doh path /dns-query` → method guard GET/POST + `request_body max_size 64KB` → `reverse_proxy https://127.0.0.1:8443` with `transport http { versions 2; tls_server_name {http.request.tls.server_name}; keepalive off }` (`keepalive off` = fresh upstream TLS dial per request — a pooled h2 conn would pin the first client's dial-time SNI as the credential); every other wildcard path aborts; the wildcard site has no `log` block, so DoH on `:443` stays out of access.log.
- Direct `:8443` unchanged: dnsdist `addDOHLocal` on `0.0.0.0:8443`, h2-only, real client IP.

**Walkthrough Summary**:
- iPhone/macOS DoH dead after the 4f deploy while direct-`:8443` clients and DoT kept working → traced to Apple ignoring the ServerURL port (verified on iOS+macOS).
- Owner restored the Caddy `:443` hop for `/dns-query` only; the `tls_server_name` passthrough keeps the SNI credential model; proxied traffic arrives at dnsdist from `127.0.0.1` like the pre-4f `:8053` hop, so per-IP DoH rate-limit aggregation is unchanged.
- Same-day follow-up: `core/pure/doh.ts` `dohUrl(sni)` now returns the portless `https://<sni>/dns-query` (`DOH_HTTPS_PORT` deleted) — every generated profile dials `:443`, making the Caddy route the canonical client path; dnsdist `0.0.0.0:8443` stays public for explicit-port clients (incl. already-issued profiles); `dohProbe`/the add-profile probe retarget `127.0.0.1:443` (client path through both hops). Committed as `5298b91`.
- Post-deploy wrinkle: after the Caddy reload every upstream dial to `127.0.0.1:8443` timed out (`i/o timeout` → 502s in the Caddy error log, `doh-test`/`dot-test` FAIL) while dnsdist itself was fine — a `systemctl restart caddy` cleared the stuck transport state; `check` then went fully green and the iPhone confirmed working on the previously installed (still `:8443`-bearing) profile. Signature to watch: `doh-test`+`dot-test` failing together with `dial tcp 127.0.0.1:8443: i/o timeout` in `journalctl -u caddy`.

**Evidence**:
- Verified: `server/caddy/Caddyfile` wildcard block (route, method guard, body cap, h2 transport, `tls_server_name`, `keepalive off`) and `server/dnsdist/dnsdist.conf` (`doh="0.0.0.0:8443"`, `addDOHLocal`, `enableProxyProtocol=false`) — file reads this session.
- Verified: commits `9a17df8`, `336d86a` in `git log`.

**Execution Rules**: none — docs-only update describing the already-deployed fix.

**Current Status / TODOs**:
- [x] Caddyfile fix live on mini (owner-side)
- [x] Docs updated to the dual-path architecture: KI-01/02/03/05, server+core KIs, conventions, README, owner manuals (01/02/03/06), decision-record addendum, roadmap 4f done-marker, this entry
- [x] Same-day follow-up committed `5298b91` + deployed: portless profile URL `https://<sni>/dns-query` is canonical (`:443` via Caddy); `:8443` kept for explicit-port clients
- [x] Verified on device: iPhone works on the previously installed profile; `check` fully green after the Caddy restart; `update-all-profiles` regenerated all 8 mobileconfigs portless

**Blockers**: none

**Files Modified**: `docs/ki/server/01-architecture-and-flow.md`, `docs/ki/server/02-profiles-and-filtering.md`, `docs/ki/server/03-security-and-networking.md`, `docs/ki/server/05-monitoring-and-cli.md`, `docs/ki/server/README.md`, `docs/ki/core/01-shared-core.md`, `docs/ki/core/README.md`, `docs/ki/conventions.md`, `README.md`, `docs/manual/01-manual.md`, `docs/manual/02-reference.md`, `docs/manual/03-troubleshooting.md`, `docs/manual/06-technologies.md`, `docs/plans/decisions/2026-11-20-target-architecture.md`, `docs/plans/roadmap.md`, `docs/work-log.md`
**Plan**: N/A (incident fix, already deployed)
**Git Context**: `main` @ `5298b91` `serve doh on 443 for apple clients` (pushed + deployed)
**Verification Status**: Verified — `npm run check` green (552/552); change reviews #7-#9 clean after fixes; owner-verified on iPhone + `check` green on mini
**Pushed**: Yes (`5298b91`)
**Deployed**: Yes (`5298b91` — owner `deploy` output; Caddy restarted once for stuck upstream dials)
**Status**: Done

## [2026-11-22 16:28] [nxd] [main] remove service own-domain level — implemented, review clean

**Objective & Rationale**: Owner wants custom domain rules to stop auto-applying to every user — the `service` level of `own_domains` (14 rules imported from the old Pi-hole admin panel, hitting every profile) is removed totally; account/user/profile rules stay for manual adds.

**Implementation Plan Summary**:
- Plan `.agents/plans/2026-11-22-remove-service-own-domain-level.md` — 2 plan-review rounds clean, owner approved. Design: delete the `service` level everywhere (types, `resolveOwnTarget`, `ruleApplies`, the four domain commands, command list, `service`/`*_service` reserved-name guards); `ruleApplies` gets a safe default so stale rows can never apply; own-domain levels become account/user/profile (three).
- Prod data step: the 14 `service` rows are deleted with `del-domain service` on mini BEFORE deploy (the old build still has the command).

**Walkthrough Summary**:
- Design discussion: owner picked "remove entirely" over preset/link variants — manual per-user adds are enough.
- Plan written, `check-plan.sh` → "plan ok"; plan review #1: 5 findings — all fixed; #2: 1 low — fixed.
- Implemented per plan: `service` out of `OwnLevel`/`OwnDomainLevel`/`OwnTargetSpec`/`resolveOwnTarget`/`ownStoreKey`; `ruleApplies` gained `default: return false` (a stale row never applies); the `service`/`*_service` creation guards removed from addUser/addProfile; the four domain commands + LIST text drop the service target. 12 test files reworked + a new stale-`service`-row test proves the default; KIs + Finnish manuals + roadmap item recorded.
- Change review #1: no findings.

**Evidence**:
- Verified: `npm run check` green — tsc, eslint, prettier, `node --test tests/` 555/555.
- Verified: change review #1 → no findings (`.agents/reports/verification-findings.md`).
- Verified: removal surface — `core/users/own-domains.ts`, `core/users/users-cdb.ts`, `core/store/db.ts`, `commands/users/{deny,allow,del,show}-domains.ts`, `core/system/commands.ts`, `core/users/lifecycle.ts`, `core/profiles/lifecycle.ts` — file reads + edits this session; tests subagent ran the 12 touched test files (61 pass).
- Unverified: the 14 service rows exist on mini and match the known list — owner runs `show-domains service` before plan step 1; all owner test steps are `after push` on mini.

**Execution Rules**: owner test steps run on mini after push, in order: `show-domains service` (expect the 14) → delete all via `del-domain service` → `deploy` → `file-check accept && check` → service commands error as user names → `why` shows no own-deny for the deleted names.

**Current Status / TODOs**:
- [x] Plan written, `check-plan.sh` ok, 2 plan-review rounds clean, owner approved
- [x] Implement per the plan — `npm run check` green (555/555), change review #1 clean
- [ ] Commit + push (message via create-commit-msg, owner-approved)
- [ ] Owner `after push` steps on mini — delete the 14 rules BEFORE deploy, then deploy → `file-check accept && check` → verify service gone + `why`
- [ ] Finalize

**Blockers**: none

**Files Modified**: `core/users/{own-domains,users-cdb,lifecycle}.ts`, `core/profiles/lifecycle.ts`, `core/store/db.ts`, `core/system/commands.ts`, `commands/users/{deny,allow,del,show}-domains.ts`, `tests/` (12 files), `docs/ki/{conventions.md,core/01-shared-core.md,server/02-profiles-and-filtering.md,server/05-monitoring-and-cli.md,server/README.md}`, `docs/manual/{01-manual,02-reference,05-recovery}.md`, `docs/plans/roadmap.md`, `docs/work-log.md` — uncommitted
**Plan**: `.agents/plans/2026-11-22-remove-service-own-domain-level.md`
**Git Context**: `main` @ `50e7675` + uncommitted change set

**Verification Status**: Verified - No Issues (change review #1)
**Pushed**: No
**Deployed**: No
**Status**: In progress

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

## [2026-11-22 11:33] [nxd] [main] roadmap 4b Caddy egress allowlist — done

**Objective & Rationale**: Roadmap 4b (#4) — the `caddy` user could open any outbound connection; restrict it to TCP 443 (ACME + OVH DNS-01 API) with the `_dnsdist` owner-match pattern, everything else logged `[CADDY-OUT]` and rejected.

**Implementation Plan Summary**:
- Plan `.agents/plans/2026-11-22-caddy-egress-allowlist.md` — approved by owner 2026-11-22 (2 plan-review rounds, round 2 clean). Design: ufw `owner-match` for uid `caddy` — ACCEPT tcp/443, LOG `[CADDY-OUT]` + REJECT for the rest (v4+v6, after the `_dnsdist` block); `check` gains a `caddy-out` warn, `live` prints `OUT caddy`; KI + Finnish manuals updated. Owner confirmed `systemctl show caddy.service -p User --value` → `caddy` on mini.

**Walkthrough Summary**:
- Firewall: three caddy rules added after the `_dnsdist` block in `server/ufw/before.rules:41-45` and `server/ufw/before6.rules:37-41` (both deploy via existing manifest `ufw-reload` rows).
- Code: `core/checks/check.ts:212-215` `caddy-out` warn (network side, not `machineWarns`); `core/system/live.ts:185-208` `outLine` matches `DNSDIST-OUT`|`CADDY-OUT` → `OUT   caddy · <dst>:<dpt> blocked`.
- Tests: `live.test.ts` CADDY-OUT fixture + expected OUT line; `check.test.ts` new `caddy-out` warn test (journalctl stub keyed on `_TRANSPORT=kernel`).
- Docs: KI-01/03/05 + README + conventions coupling line; manuals 01/02/03/04/06 (Finnish); 05-recovery confirmed no change. Docs chunk via background subagent; tests chunk via background subagent.
- Deviations (in plan "As built"): roadmap 4b done-marking deferred to the finalize commit (needs the commit hash — 4a convention); review added a `live`-row fix in 03-troubleshooting and a `[CADDY-OUT]`-never-expected sentence in 04-incident.

**Evidence**:
- Verified: `npm run check` green — tsc, eslint, prettier, `node --test tests/` 554/554 (was 553, +1 new test).
- Verified: change review #1 → 1 low finding (03-troubleshooting `live` row dnsdist-only) fixed; change review #2 → no findings (`.agents/reports/verification-findings.md`).
- Verified: owner mini output — `systemctl show` → `caddy`; `deploy` → `deployed 0ac62fb` (no ufw reload failure); iptables shows uid 996 ACCEPT tcp/443 → LOG `[CADDY-OUT]` → REJECT; `sudo -u caddy curl` HTTPS → `HTTP 200`, HTTP port 80 → `HTTP 000`/`exit=7`; kernel log shows `[CADDY-OUT] … DPT=80`; `check` → `network CHECK caddy-out`, after `reset-logs` → `network OK · machine OK`. All 8 plan steps passed.
- Verified: rule shape is a line-for-line mirror of the proven `_dnsdist` block; deploy's `ufw reload` auto-restores previous rules on failure (`server/deploy.ts`).

**Execution Rules**: plan `.agents/plans/2026-11-22-caddy-egress-allowlist.md`; all owner test steps `after push` on mini; roadmap 4b done-marking (with commit hash) goes into the finalize commit together with the work-log, per the 4a convention.

**Current Status / TODOs**:
- [x] Plan written, `check-plan.sh` ok, owner approved
- [x] Implement — `npm run check` green (554/554), change reviews #1-#2 clean
- [x] Commit `0ac62fb` + push
- [x] Owner `after push` steps on mini — all 8 passed with pasted output
- [x] Finalize: roadmap 4b + #4 marked done (`0ac62fb`), work-log done, plan + scratch deleted

**Blockers**: none

**Files Modified**: `server/ufw/before.rules`, `server/ufw/before6.rules`, `core/checks/check.ts`, `core/system/live.ts`, `tests/core/checks/check.test.ts`, `tests/core/system/live.test.ts`, `docs/ki/{conventions.md,server/01-architecture-and-flow.md,server/03-security-and-networking.md,server/05-monitoring-and-cli.md,server/README.md}`, `docs/manual/{01-manual,02-reference,03-troubleshooting,04-incident,06-technologies}.md`, `docs/plans/roadmap.md`, `docs/work-log.md` — committed `0ac62fb` + finalize commit
**Plan**: `.agents/plans/2026-11-22-caddy-egress-allowlist.md` (deleted at finalize — all test steps passed)
**Git Context**: `main` @ `0ac62fb` `add caddy egress allowlist` (pushed) + finalize commit

**Verification Status**: Verified - No Issues (change reviews #1-#2)
**Pushed**: Yes (`0ac62fb`)
**Deployed**: Yes (`0ac62fb` — owner `deploy` output: `deployed 0ac62fb`)
**Status**: Done

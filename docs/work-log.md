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

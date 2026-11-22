## [2026-11-22 11:27] [nxd] [main] roadmap 4b Caddy egress allowlist — implemented, awaiting commit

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
- Verified: rule shape is a line-for-line mirror of the proven `_dnsdist` block; deploy's `ufw reload` auto-restores previous rules on failure (`server/deploy.ts`).
- Unverified: live iptables behavior, `sudo -u caddy` curl probes, `check`/`live` output on mini — owner `after push` steps 1–8 in the plan.

**Execution Rules**: plan `.agents/plans/2026-11-22-caddy-egress-allowlist.md`; all owner test steps `after push` on mini; roadmap 4b done-marking (with commit hash) goes into the finalize commit together with the work-log, per the 4a convention.

**Current Status / TODOs**:
- [x] Plan written, `check-plan.sh` ok, owner approved
- [x] Implement — `npm run check` green (554/554), change reviews #1-#2 clean
- [ ] Commit + push — awaiting owner approval of the commit message
- [ ] Owner `after push` steps on mini (plan "Test it yourself" 1–8)
- [ ] Finalize: roadmap 4b done-marking + work-log, then delete plan + scratch

**Blockers**: none — awaiting owner commit approval

**Files Modified**: `server/ufw/before.rules`, `server/ufw/before6.rules`, `core/checks/check.ts`, `core/system/live.ts`, `tests/core/checks/check.test.ts`, `tests/core/system/live.test.ts`, `docs/ki/{conventions.md,server/01-architecture-and-flow.md,server/03-security-and-networking.md,server/05-monitoring-and-cli.md,server/README.md}`, `docs/manual/{01-manual,02-reference,03-troubleshooting,04-incident,06-technologies}.md` — uncommitted
**Plan**: `.agents/plans/2026-11-22-caddy-egress-allowlist.md`
**Git Context**: `main` @ `6c3f291` (= origin), changes uncommitted

**Verification Status**: Verified - No Issues (change reviews #1-#2)
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-11-22 11:18] [nxd] [main] roadmap 4c fallback resolver — DNS4EU replaces Elisa

**Objective & Rationale**: Owner changed the 4c fallback-resolver decision made earlier today (was: Elisa `193.229.0.40`/`193.229.0.42`, `resolver1/2.elisa.fi` — recorded in `docs/work-log-archive/2026-11.md`): DNS4EU `86.54.11.1`/`86.54.11.201` (`protective.joindns4.eu`, DNS4EU public service run by Whalebone s.r.o., Czech Republic — EU/GDPR service; the `protective` variant also blocks malicious domains).

**Implementation Plan Summary**:
- Docs-only: update the two resolver mentions in `docs/plans/roadmap.md` (the 4c bullet and the server-side "Fallback resolver" bullet) and record the decision here. No code — the fallback resolver is not implemented yet (`server/dnsdist/dnsdist.conf` still has only the unbound upstream).

**Walkthrough Summary**:
- Verified DNS4EU facts before writing: `86.54.11.1`/`86.54.11.201` are the IPv4 pair of the "protective" variant, `protective.joindns4.eu` its hostname, operator Whalebone s.r.o. (Czech Republic), AS198121 — web sources: joindns4.eu, proxies.sx, dnsium.com.
- Change review #1 flagged the missing work-log entry → added; #2 flagged the entry format → rewritten to the standard fields.

**Evidence**:
- Verified: `docs/plans/roadmap.md` resolver mentions now name DNS4EU `86.54.11.1`/`86.54.11.201` — file read after edit.
- Verified: DNS4EU IPs, hostname, operator and variant filtering — web sources above (not a live DNS query).
- Verified: change reviews #1–#2 ran on the docs diff; reports in `.agents/reports/review-4c-dns4eu.md`.

**Execution Rules**: none

**Current Status / TODOs**:
- [x] Roadmap resolver mentions updated to DNS4EU
- [x] Decision recorded in this entry

**Blockers**: none

**Files Modified**: `docs/plans/roadmap.md`, `docs/work-log.md`
**Plan**: None
**Git Context**: uncommitted; prior related commit `20b97b5` recorded the Elisa choice

**Verification Status**: Reviewed (docs) - no open findings
**Pushed**: With this commit
**Deployed**: Not needed
**Status**: Done

## [2026-11-22 10:21] [nxd] [main] backup schedule systemd timer → cron — done

**Objective & Rationale**: Owner request — "convert it to cron": `backup.timer`/`backup.service` were the only custom systemd timer (everything else scheduled runs from `/etc/cron.d/nxd`); the timer came in with the initial import, not a deliberate choice. Resolves the roadmap "Cron vs systemd timers" item.

**Implementation Plan Summary**:
- Plan `.agents/plans/2026-11-22-backup-timer-to-cron.md` (`Size: small`): one cron line `30 3 * * * root /opt/nxd/commands/system/backup.ts >> /var/log/backup.log 2>&1` in `server/cron/nxd`; units + manifest rows deleted; docs/KI/roadmap updated. Accepted losses: `Persistent=` catch-up, journald capture, cron jitter.
- Owner steps: disable+rm units BEFORE deploy (no double run tonight), deploy, `grep` cron line + `file-check accept`, tomorrow's `/var/log/backup.log` + `check`.

**Walkthrough Summary**:
- Survey: `backup.timer`/`backup.service` hits mapped (cron file, manifest rows, `backup.ts` comment, KI-04/05, manuals 01/02/05/06, roadmap); `tests/server/deploy.test.ts` fixture confirmed unrelated; `/etc/cron.d` not in `fileCheckPaths`, `/etc/systemd/system` is.
- Implemented: cron line added, units deleted, manifest rows dropped, comment + all docs updated (docs chunk via background subagent).
- `npm run check` green (tsc, eslint, prettier, 553/553); change review #1 → 3 findings fixed (stale "timers" mention in 02-reference, work-log self-contradiction, mechanism cell naming), #2 → no findings.

**Evidence**:
- Verified: `server/cron/nxd:7` line format matches the 9 siblings; manifest row `server/cron/nxd|/etc/cron.d/nxd|644|none` deploys it; `npm run check` → 553/553; change reviews #1-#2 clean (round-2 report deleted with the previous task's finalize scratch cleanup).
- Verified: owner mini output — units disabled+removed (`0 timers listed`), `deploy` → `deployed 1ed922c`, `grep backup /etc/cron.d/nxd` shows the new line, `file-check accept` baseline saved.
- Unverified: step 4 — tomorrow ~03:35 cron run in `/var/log/backup.log` + fresh `Backup` row; owner deferred ("I will report later if it does not work").

**Execution Rules**: plan `.agents/plans/2026-11-22-backup-timer-to-cron.md`; all owner test steps `after push` on mini; the unified-backup task's step 7 (`journalctl -u backup.service`) is superseded — the timer is deleted before its first run.

**Current Status / TODOs**:
- [x] Plan written, `check-plan.sh` ok, owner approved (Size: small — self-check)
- [x] Implement — `npm run check` green (553/553), change reviews #1-#2 clean
- [x] Commit `ab19dd9` + push (with the work-log commit)
- [x] Owner `after push` steps on mini — steps 1–3 passed with pasted output (units disabled+removed, `0 timers listed`, deploy `1ed922c`, cron line live in `/etc/cron.d/nxd`, baseline saved); step 4 (tomorrow's `/var/log/backup.log` + `check`) deferred by owner — "finish the task, I will report later if it does not work"
- [x] Finalize work-log entry — owner confirmed

**Blockers**: none — step 4 observable tomorrow ~03:35; owner reports on failure

**Files Modified**: `server/cron/nxd`, `server/manifest`, `server/systemd/backup.{service,timer}` [del], `core/system/backup.ts` (comment), `docs/ki/server/{04-operations-and-deploy,05-monitoring-and-cli}.md`, `docs/manual/{01-manual,02-reference,05-recovery,06-technologies}.md`, `docs/plans/roadmap.md` — committed `ab19dd9`
**Plan**: `.agents/plans/2026-11-22-backup-timer-to-cron.md` (kept — step 4 still observable tomorrow)
**Git Context**: `main` @ `ab19dd9` `move backup schedule from systemd timer to cron` + work-log commits `713a0ed`/`1ed922c`

**Verification Status**: Verified - No Issues (change reviews #1-#2)
**Pushed**: Yes (`ab19dd9`, `713a0ed`, `1ed922c`)
**Deployed**: Yes (`1ed922c` — owner `deploy` output: `deployed 1ed922c`)
**Status**: Done

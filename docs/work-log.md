## [2026-11-22 02:50] [nxd] [main] roadmap item 4a — class A small fixes — done, owner tests passed

**Objective & Rationale**: Owner asked to plan roadmap item 4 (Remaining class A) minus the VPS-tagged items (#5 cloud backup, monitoring). Owner approved the split into 4a (small fixes #8+#9), 4b (Caddy egress allowlist), 4c (fallback resolver); approved #9; chose the fallback resolver.

**Implementation Plan Summary**:
- Plan `.agents/plans/2026-11-22-class-a-small-fixes.md` (`Size: small`): #8 `server/deploy.ts:372`/`:730-733` → shared `execCode` (`core/runtime/exec.ts:97`), drop the `constants` import; #9 `public-stats.ts:50,55` → `String(n)`, delete now-unused `awkG6` (`core/pure/format.ts:125-153`) + its test; stats.json pins stay, one >6-digit pin added; deploy.test.ts gains a SIGTERM→143 case.
- Roadmap records the split; old sections renumbered 4b→4d, 4c→4e (label collision found in review); fallback resolver = Elisa `193.229.0.40`/`193.229.0.42` (`resolver1/2.elisa.fi`).

**Walkthrough Summary**:
- Verified every plan cite against source (deploy.ts, exec.ts, public-stats.ts, stats.ts, format.ts, tests, helpers.ts, Caddyfile, template JS, KI rows).
- `check-plan.sh` → `plan ok`; `Size: small` → agent self-check, no plan-review subagent.
- Change review #1 (docs): 1 high (new 4b/4c labels collided with existing `## 4b`/`## 4c` sections) → renumbered old sections to 4d/4e + updated refs in roadmap.md and conventions.md:32; #2: no findings (`.agents/reports/review-item4-split{,-r2}.md`).
- Implemented: `deploy.ts` both exit-code sites → `execCode`, `constants` import dropped; `public-stats.ts` → `String(n)` ×4, `awkG6` deleted from `format.ts` + its test; new pins — stats.json `1234567` full digits, deploy SIGTERM→143; KI-01 `format.ts` row updated.
- `npm run check` green (tsc, eslint, prettier, 558/558 tests); code change review #1: no findings (`.agents/reports/verification-findings.md`).

**Evidence**:
- Verified: cited lines read this session — deploy.ts:12,34,347,372,730-733; exec.ts:95-104; public-stats.ts:11,50,55; stats.ts:56-58,114-115; format.ts:125-153; format.test.ts:13,167-181; helpers.ts:87-93,129-130; template.html:617-621,632; manifest:8; links:44; conventions.md:131; KI-01:86, KI-04:33, KI-05:232.
- Verified: Elisa IPs — `193.229.0.40`/`193.229.0.42` = `resolver1/2.elisa.fi`, AS719 Elisa Oyj (web: bgp.he.net, ipinfo.io).
- Verified: `check-plan.sh` → `plan ok`; `npm run check` → 558 pass 0 fail; change reviews in `.agents/reports/`.
- Unverified: owner test steps (all `after push` on mini) — pending.

**Execution Rules**: plan `.agents/plans/2026-11-22-class-a-small-fixes.md`; `Size: small` → implemented in this session after approval; owner test steps all `after push` on mini (two `deploy` runs, stats.json cat, `check`).

**Current Status / TODOs**:
- [x] Item-4 split approved and recorded in roadmap; plan written, `check-plan.sh` ok, docs review clean (round 2)
- [x] Implement the approved plan — checks green, change review #1 no findings
- [x] Owner tests on mini after push — all 4 steps passed (`deploy` ×2, stats.json valid, `file-check accept` + `check` all OK); owner enabled the public page to produce stats.json
- [x] Finalize: roadmap #8/#9/4a done marks, work-log finalize

**Blockers**: none

**Files Modified**: `server/deploy.ts`, `core/pure/format.ts`, `core/system/public-stats.ts`, `tests/core/pure/format.test.ts`, `tests/core/system/public-stats.test.ts`, `tests/server/deploy.test.ts`, `docs/ki/core/01-shared-core.md`, `docs/plans/roadmap.md`, `docs/ki/conventions.md`, `docs/work-log.md` (code+tests+KI committed `03b3c02`; roadmap done-marks + this entry in the finalize commit)
**Plan**: `.agents/plans/2026-11-22-class-a-small-fixes.md` (deleted at finalize — owner confirmed all test steps)
**Git Context**: `main` @ `03b3c02` `share deploy exit codes and print full stats counts` (pushed; `20b97b5` records the roadmap split)

**Verification Status**: Verified - No Issues (change review #1; docs reviews #1-#2 earlier)
**Pushed**: Yes (`03b3c02`)
**Deployed**: Yes (`03b3c02` — owner `deploy` output: `deployed 03b3c02`)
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

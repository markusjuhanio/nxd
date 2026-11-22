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

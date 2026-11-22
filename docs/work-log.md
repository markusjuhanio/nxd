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

## [2026-11-22 10:21] [nxd] [main] backup schedule systemd timer → cron — implemented, owner tests pending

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
- Unverified: owner `after push` steps on mini (unit rm, deploy, cron line, tomorrow's log) — pending.

**Execution Rules**: plan `.agents/plans/2026-11-22-backup-timer-to-cron.md`; all owner test steps `after push` on mini; the unified-backup task's step 7 (`journalctl -u backup.service`) is superseded — the timer is deleted before its first run.

**Current Status / TODOs**:
- [x] Plan written, `check-plan.sh` ok, owner approved (Size: small — self-check)
- [x] Implement — `npm run check` green (553/553), change reviews #1-#2 clean
- [x] Commit `ab19dd9` + push (with the work-log commit)
- [ ] Owner `after push` steps on mini (4 steps in the plan's "Test it yourself")
- [ ] Finalize work-log entry

**Blockers**: none — awaiting owner after-push tests on mini

**Files Modified**: `server/cron/nxd`, `server/manifest`, `server/systemd/backup.{service,timer}` [del], `core/system/backup.ts` (comment), `docs/ki/server/{04-operations-and-deploy,05-monitoring-and-cli}.md`, `docs/manual/{01-manual,02-reference,05-recovery,06-technologies}.md`, `docs/plans/roadmap.md` — committed `ab19dd9`
**Plan**: `.agents/plans/2026-11-22-backup-timer-to-cron.md`
**Git Context**: `main` @ `ab19dd9` `move backup schedule from systemd timer to cron` (pushed with the work-log commit)

**Verification Status**: Verified - No Issues (change reviews #1-#2)
**Pushed**: Yes (`ab19dd9`)
**Deployed**: No
**Status**: In progress

## [2026-11-22 04:31] [nxd] [main] unified backup command — implemented, owner tests passed

**Objective & Rationale**: Owner request — merge `backup-infra` + `backup-disk` into one `backup` command (the whole USB age-backup flow in-process) and remove the manual symmetric-gpg mode. Records the roadmap item-3 decision: keep the custom tar|age pipeline (restic/borg rejected); the cloud upload stays a later task (item 4 #5, owner marked it "when VPS confirmed" in `0ce86ea`).

**Implementation Plan Summary**:
- `core/system/backup.ts` [NEW]: mount → `collectState` + `snapshotDataDb` + `files.tgz` → `tar | age -R` → admin-audit mirror → 7-day prune → df → `backup.status` → always umount; `commands/system/backup.ts` renders `backup: <path>` + df line, exit 0/2 — no child process.
- Removed: the gpg manual branch, `manualBackupStatus`, the `manual-backup` warn, the `Manual` UPKEEP row, `backupOutDir`, `bin.gpg`; `restore-test` keeps `.gpg`/`.age` decrypt for old backups, SOURCE-BOUND cites recomputed.
- systemd `backup-disk.*` → `backup.*` (owner steps: disable old timer before deploy; rm old units + enable new + `file-check accept` after); one `backup` link; commands list one `sudo backup`; KI + Finnish manuals + legal-checklist + roadmap updated.

**Walkthrough Summary**:
- Mapped both commands, every reader (`check`/`details`/`check-all`/`check-details`/`status.ts`), deploy wiring (manifest file-rows do not delete stale units; the links sweep removes stale links), tests and docs.
- Plan written `.agents/plans/2026-11-22-unified-backup-command.md`; `check-plan.sh` → `plan ok` after two placeholder fixes.
- Plan review #1: 5 findings (2 medium — `file-check accept` ordering vs the unit `rm`, restore-test doc-cite cascade; 3 low) → all fixed; #2: no findings (`.agents/reports/plan-review-unified-backup{,-r2}.md`).
- Plan approved by owner 2026-11-22; decisions answered: rename units to `backup.*`, drop the manual gpg mode.
- Implemented: `core/system/backup.ts` (merged mount→state→tar|age→mirror→prune→status→umount, in-process) + `commands/system/backup.ts`; old `backup-infra`/`backup-disk` sources, commands, systemd units and tests deleted; readers (`status`/`check`/`details`/`check-all`/`check-details`), `context`/`bin`, `commands.ts`, `restore-test` cites, `server/{links,manifest}`, KI + Finnish manuals + legal-checklist + roadmap all updated.
- `npm run check` green (tsc, eslint, prettier, 553/553); change review #1 → 3 findings fixed (workdir rm must survive umount failure — regression test added; two Finnish doc leftovers), #2 → 1 finding fixed (restore-test cite `backup.ts:251`→`:256`) (`.agents/reports/verification-findings.md`).

**Evidence**:
- Verified: cited lines read this session — `backup-infra.ts` (manual/auto branches), `backup-disk.ts` (mount/spawn/prune/status/umount), `status.ts`, `check.ts:404-415`, `details.ts`, `check-all.ts:75-78,122`, `check-details.ts:83-86`, `context.ts:12-17,78-81`, `bin.ts:20,47`, `commands.ts:81-84`, `manifest:24-25`, `links:8-9`, both systemd units, `restore-test.ts:174-226` cites, both backup test pairs, KI-04/05/06, `core/01`, `conventions.md:104-105`, manuals.
- Verified: `npm run check` → tsc + eslint + prettier + 553/553 tests pass; change-review reports in `.agents/reports/verification-findings.md`.
- Unverified: owner `after push` test steps on mini (timer swap, real `sudo backup`) — pending.

**Execution Rules**: plan `.agents/plans/2026-11-22-unified-backup-command.md`; "For the owner" holds the timer-swap order and rollback steps; all owner test steps are `after push` on mini.

**Current Status / TODOs**:
- [x] Plan written, `check-plan.sh` ok, plan review clean (round 2), owner approved
- [x] Implement the approved plan — `npm run check` green (553/553), change reviews #1-#2 findings all fixed
- [x] Owner approves commit message → commit + push
- [x] Owner `after push` test steps on mini — steps 1–6 passed with pasted output (timer disabled, deploy `299f146`, units rm'd + `backup.timer` enabled, `sudo backup` OK + unmounted, `check`/`details` clean, `commands` lists `sudo backup`); step 7 (`journalctl -u backup.service`) superseded — owner chose cron conversion before the timer's first run, verification continues as the backup-cron task's step 4
- [x] Finalize work-log entry — owner confirmed ("finish the previous task")

**Blockers**: none

**Files Modified**: `core/system/backup.ts` [new], `commands/system/backup.ts` [new], `core/system/{backup-infra,backup-disk}.ts` [del], `commands/system/{backup-infra,backup-disk}.ts` [del], `server/systemd/backup{,-disk}.{service,timer}` (rename), `server/{links,manifest}`, `core/checks/{status,check,details}.ts`, `core/runtime/{context,bin}.ts`, `core/system/{commands,restore-test}.ts`, `commands/checks/{check-all,check-details}.ts`, `tests/{helpers,core/checks/status.test,core/system/{commands,restore-test,backup}.test,commands/system/backup.test}.ts` (+4 old backup tests deleted), `docs/ki/{conventions,core/01-shared-core,server/04-operations-and-deploy,server/05-monitoring-and-cli,server/06-conventions}.md`, `docs/manual/{01,02,03,05,06}*.md`, `docs/plans/{legal-checklist,roadmap}.md` — committed `299f146`
**Plan**: `.agents/plans/2026-11-22-unified-backup-command.md` (deleted at finalize)
**Git Context**: `main` @ `299f146` `merge backup-infra and backup-disk into one backup command`

**Verification Status**: Verified - No Issues (change reviews #1-#2, all findings fixed)
**Pushed**: Yes (`299f146`)
**Deployed**: Yes (`299f146` — owner `deploy` output: `deployed 299f146`)
**Status**: Done

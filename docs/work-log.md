## [2026-11-22 01:21] [nxd] [main] unified backup command — plan approved, not started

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

**Evidence**:
- Verified: cited lines read this session — `backup-infra.ts` (manual/auto branches), `backup-disk.ts` (mount/spawn/prune/status/umount), `status.ts`, `check.ts:404-415`, `details.ts`, `check-all.ts:75-78,122`, `check-details.ts:83-86`, `context.ts:12-17,78-81`, `bin.ts:20,47`, `commands.ts:81-84`, `manifest:24-25`, `links:8-9`, both systemd units, `restore-test.ts:174-226` cites, both backup test pairs, KI-04/05/06, `core/01`, `conventions.md:104-105`, manuals.
- Verified: `check-plan.sh` → `plan ok`; plan-review reports in `.agents/reports/`.
- Unverified: none — both owner decisions answered at approval (rename units, drop manual gpg).

**Execution Rules**: plan `.agents/plans/2026-11-22-unified-backup-command.md`; "For the owner" holds the timer-swap order and rollback steps; all owner test steps are `after push` on mini.

**Current Status / TODOs**:
- [x] Plan written, `check-plan.sh` ok, plan review clean (round 2), owner approved
- [ ] Implement the approved plan — new session: `Implement the approved plan .agents/plans/2026-11-22-unified-backup-command.md (unified backup command); start from implementation.`

**Blockers**: none — approved, awaiting implementation session

**Files Modified**: none in the repo (plan + reports are `.agents/` scratch)
**Plan**: `.agents/plans/2026-11-22-unified-backup-command.md`
**Git Context**: `main` @ `4deb1b8` `record unified backup plan in work-log` (on `0ce86ea` `update roadmap`)

**Verification Status**: N/A (plan only, no code changed)
**Pushed**: Yes (4deb1b8)
**Deployed**: Not needed
**Status**: In progress

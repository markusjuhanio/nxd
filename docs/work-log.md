## [2026-11-23 00:40] [nxd] [main] 4d P1 — finish the command shape

**Objective & Rationale**: roadmap 4d task P1 (workaround-scan W1/W2/W3/W11): commands own their exit codes and usage errors, shared formatters live in `core/pure/`, small duplicates deduped — output and exit codes unchanged except `elevate`'s signal-kill exit (now `execCode`'s 128+signo, was 1).

**Plan**: `.agents/plans/2026-11-23-p1-command-shape.md` — approved by owner ("commit and push when reviewed").

**Implementation Plan Summary**:
- `checkUpdates` → `Promise<void>`; `commands/system/update-check.ts` a real `main` (the last `export const main = <core fn>` alias gone); `tests/commands/delegation.test.ts` deleted.
- `why`/`inspect`/`debug-user`/`debug-log` usage errors → `throw new NxdError('usage', …)` (same stderr + exit 1 via `runMain`); `restore-test` untouched (exit 2 → D3).
- `listsRowText`/`windowLabel`/`blocklistSummary` → `core/pure/format.ts`; `colorDebugLine` → private in `commands/checks/debug-log.ts`.
- W11: `validName` in `getAccount`, `execCode` in `elevate`, shared `errText` in `fsx.rmReason`, one module-level `overflow` in `exec.ts`; test helpers renamed `outText`/`errText` → `stdoutText`/`stderrText` (production `errText` untouched in the 4 files that import it).

**Walkthrough Summary**:
- Bulk helper rename done by a worker subagent (48 files, per-import scoping); I did core/commands/docs + the six test files the rename could not cover.
- `npm run check` first failed on import-sort + a stray worker script under `.agents/` — `eslint --fix` + script removal + `prettier --write` → green (563/563).
- Change review 2 rounds: r1 one low (a renamed comment pointed at the wrong `errText`), fixed; r2 clean.

**Evidence**:
- Verified: `npm run check` green in-repo (typecheck, eslint, prettier, 563 tests); change-review reports `.agents/reports/verification-findings.md` (round 2 "no findings"); `git status` clean after push `622d602`.
- Verified (owner, mini): `deploy` → `deployed 541e1be`, `file-check accept` baseline 305 entries, `check` all OK; `why nxd_markus default` (missing domain) → `usage: why <user> <profile> <domain>` on stderr, non-zero exit (`&&` chain halted); `why` with full args correct on two domains; `/opt/nxd/commands/system/update-check.ts` → no output, `echo $?` = 0, `TS=` line present in `/var/lib/nxd-updates/status`.

**Execution Rules**: server deploy/tests are owner-run; `update-check` has no `/usr/local/bin` link — call the deployed path.

**Current Status / TODOs**:
- [x] implement P1 (W1/W2/W3/W11) + KI docs
- [x] `npm run check` green
- [x] change review (2 rounds, round 2 no findings)
- [x] commit `622d602` + push
- [x] owner: `deploy` on mini → `deployed 541e1be`, `file-check accept` (305 entries), `check` all OK
- [x] owner: plan "Test it yourself" — `why` usage→stderr + non-zero exit; `/opt/nxd/commands/system/update-check.ts` → exit 0 + `TS=` in `/var/lib/nxd-updates/status`

**Blockers**: None

**Files Modified**: 77 files — `commands/**`, `core/**`, `tests/**` (incl. deleted `tests/commands/delegation.test.ts`), `docs/ki/{conventions.md,core/01-shared-core.md,server/05-monitoring-and-cli.md,server/06-conventions.md}`
**Plan**: `.agents/plans/2026-11-23-p1-command-shape.md`
**Git Context**: `622d602` finish the command shape — commands own exit codes and usage; `541e1be` record 4d p1 command-shape in work-log
**Verification Status**: Verified - No Issues
**Pushed**: Yes (622d602, 541e1be)
**Deployed**: Yes (541e1be — owner `deploy` output)
**Status**: Done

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
- [ ] owner: the six server checks when convenient — a task line in roadmap 4d
- [x] owner: P7 decided — drop the `profiles.path` column

**Blockers**: None

**Files Modified**: `docs/plans/roadmap.md`
**Git Context**: `5dd7d51` record 4d base-check results and tasks in roadmap
**Verification Status**: Verified - No Issues
**Pushed**: Yes (5dd7d51)
**Deployed**: Not needed (docs only)
**Status**: Done

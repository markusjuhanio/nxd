## [2026-11-24 14:13] [nxd] [main] 4e server/links validation

- Task: roadmap item 4e, second-pass — `server/links` row validation + link changes before the prompt. Plan: `.agents/plans/server-links-validation.md` (complexity 3/10).
- Changes: `server/deploy.ts` `validLinkRow` rejects a link name outside `binDir`/`sbinDir` (or a `.`/`..` name) and a target outside `dirname(repoDir)` or with a `..` segment — fails before the scan/copy in all modes, printing the row; `pendingLinks` computes link changes once, driving the pre-`(y/n)` `links to create or repoint:` list (` (replaces an existing file)` marker), the in-sync check (a links-only commit is real work) and the apply loop; 6 new deploy tests; KI-04/KI-05 + Finnish owner docs + a Repo-checklist coupling line.
- Local checks: `npm run check` pass (608 tests).
- Review: verify-changes, 1 round — no findings (`.agents/reports/verification-findings.md`). Gate marked.
- Pushed: no.
- Deployed: no — owner `deploy` on mini pending.
- Status: in progress — commit + owner server tests pending.

## [2026-11-24 13:57] [nxd] [main] 4e pipe() early-exit hang

- Task: roadmap item 4e, second-pass Medium #2 — `pipe()` SIGPIPE teardown + `backup` `tar|age` `timeoutMs`. Plan: `.agents/plans/4e-pipe-sigpipe.md` (complexity 3/10).
- Changes: `core/runtime/exec.ts` `pipe()` destroys the previous stage's stdout (and the merged stderr feeding a dead `dst` under `stderr:'merge'`) when the next stage's child closes/errors or its stdin fails — the writer then dies of SIGPIPE like under bash; same destroy in the spawn-failed `!src || !dst` branch; `core/system/backups.ts` `tar|age` gets `timeoutMs: 600_000`; two new `pipe()` tests (early exit, downstream spawn failure); KI-01 contract states the teardown + per-stage `timeoutMs`, conventions Repo checklist gets the `pipe()`↔`pipeTar` coupling line.
- Local checks: `npm run check` pass (602 tests).
- Review: verify-changes, 2 rounds — round 1: 1 low (checklist line overclaimed `pipeTar` trigger parity, narrowed); round 2: no findings (`.agents/reports/verification-findings.md`). Gate marked. The finalize docs marks (this entry + roadmap): reviewer 1 round, no findings (`.agents/reports/review-4e-pipe-finalize.md`).
- Pushed: yes (`c0499a8` `stop pipe writers when a later stage exits`).
- Deployed: yes — owner `deploy` on mini printed `deployed c0499a8`; `file-check accept` baseline saved (309 entries); owner tests passed: `backup` printed the `infra-backup-2026-11-24.tgz.age` line + df free space, `file-check` printed `Files · OK`.
- Status: **Done**.

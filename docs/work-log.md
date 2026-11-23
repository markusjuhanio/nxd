## [2026-11-23 20:10] [nxd] [main] roadmap 4d D5 — remove deleted-script line cites

- Task: roadmap 4d D5 — strip `X.sh:NN`/`X.inc:NN` cites to deleted bash scripts from comments; keep behavior comments, no headers, no code changes.
- Plan: `.agents/plans/2026-11-23-deleted-file-cites.md` — approved by owner 2026-11-23 (complexity 3/10, plan review skipped), implemented as written.
- Files: 119 modified — comments across `core/` + `commands/` + `server/deploy.ts` + `tests/` (one codemod pass + manual repair), 5 test titles that carried cites, 3 now-false clauses in `docs/ki/core/01-shared-core.md`; ~10 files beyond the plan's count because the bare-name grep criterion caught more than the `:NN` count did.
- Walkthrough: codemod stripped the cites but ate non-cite characters and left dangling fragments; a full added-line read + 2 scout sweeps + 3 independent review rounds found ~35 broken spots, all hand-repaired against HEAD (grammar restored, no cites re-added).
- Verify: both success greps → 0 hits (`name.sh:NN` and bare `name.sh`/`name.inc` in scope); diff is comment-only (+5 test titles, +3 doc clauses, +1 `/* */` line); `npm run check` green (594/594). Change reviews: r1 17 low findings, r2 1 low — all fixed; r3 no findings (`.agents/reports/verification-findings.md`); review gate marked.
- Status: done — commits `92d3b9a` (cites out) + `aa93659` (log), pushed; deploy not needed (comment-only — rides the next ordinary deploy per plan).

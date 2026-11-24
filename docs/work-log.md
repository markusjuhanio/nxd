## [2026-11-24 14:13] [nxd] [main] 4e server/links validation

- Task: roadmap item 4e, second-pass — `server/links` row validation + link changes before the prompt. Plan: `.agents/plans/server-links-validation.md` (complexity 3/10).
- Changes: `server/deploy.ts` `validLinkRow` rejects a link name outside `binDir`/`sbinDir` (or a `.`/`..` name) and a target outside `dirname(repoDir)` or with a `..` segment — fails before the scan/copy in all modes, printing the row; `pendingLinks` computes link changes once, driving the pre-`(y/n)` `links to create or repoint:` list (` (replaces an existing file)` marker), the in-sync check (a links-only commit is real work) and the apply loop; 6 new deploy tests; KI-04/KI-05 + Finnish owner docs + a Repo-checklist coupling line.
- Local checks: `npm run check` pass (608 tests).
- Review: verify-changes, 1 round — no findings (`.agents/reports/verification-findings.md`). Gate marked. The finalize docs marks (this entry + roadmap): reviewer 1 round, no findings (`.agents/reports/review-server-links-finalize.md`).
- Pushed: yes (`8deee4b` `validate server/links rows and preview link changes`).
- Deployed: yes — owner `deploy` on mini printed `deployed 8deee4b`; `file-check accept` baseline saved (309 entries); `check` all OK; `deploy status` `repo: 8deee4b · deployed: 8deee4b` + `server is in sync with the repo`.
- Status: **Done**.

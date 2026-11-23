## [2026-11-23 22:39] [nxd] [main] 4e S1 deploy fixes

- Task: roadmap item 4e S1 — fix four silent-failure bugs in `server/deploy.ts` from the security scan (`.agents/reports/security-scan-findings.md`): unknown `after` fails loudly, `pending` written before the copy loop, rollback removes added files/dirs, `parseLinks` skips `#` comments.
- Plan: `.agents/plans/4e-s1-deploy-fixes.md` — approved 2026-11-23, not started (plan review 1 round, no findings; complexity 5/10 — owner approved same-session implementation).
- Decisions recorded in roadmap item 4e: Caddy log mask = yes, LAN IPv6 = no (comment instead), admin-audit USB mirror = keep (agent rec, owner to confirm), three notes accepted-not-fixed.
- Status: in progress — implementation next.

## [2026-11-23 22:04] [nxd] [main] fix three stale doc lines from the KI sync report

- Task: fix the three stale lines the KI sync flagged — README "service" level (removed in code), manual `ALL OK` (`check` prints `network OK · machine OK`), `show-domains` comment (a missing store throws `not-found` before the degraded path).
- Plan: none — Direct task, three one-line fixes.
- Files: `README.md` (levels now account/user/profile), `commands/users/show-domains.ts` (comment now says the target lookup throws `not-found` first), `docs/manual/05-recovery.md` (`check` expected output → `network OK · machine OK`).
- Verify: sources — `core/users/users-cdb.ts:53` (service level removed), `commands/checks/check-all.ts:44` (status line), `core/users/users.ts:126-131` + `core/users/own-domains.ts` (not-found throws before `show()`); owner runtime output `user not found: markus` confirms. verify-changes round 1 → no findings (`.agents/reports/verification-findings.md`); review gate marked.
- Status: done — pushed with this commit; no deploy (docs + comment only).

## [2026-11-23 23:26] [nxd] [main] 4e DoH per-client rate limit

- Task: roadmap item 4e, second-pass Medium — `addDOHLocal` gains `trustForwardedForHeader=true` so `MaxQPSIPRule` buckets each real client IP (from Caddy's `X-Forwarded-For`) instead of one shared `127.0.0.1` bucket for all DoH users (`.agents/reports/security-scan-findings.md`).
- Plan: `.agents/plans/4e-doh-rate-limit.md` — approved 2026-11-23 (complexity 2/10 — same-session implementation; plan review skipped per the 1-3 rule).
- Changes: `server/dnsdist/dnsdist.conf` adds `trustForwardedForHeader=true` to `addDOHLocal` + comments on why the trust is safe (loopback listener, Caddy discards client-sent `X-Forwarded-*` and sets the real client IP); `server/caddy/Caddyfile` comment on the same coupling; KI-01/02/03 + conventions (threat model, Repo checklist) and owner manuals `01`/`02`/`06` updated to say the DoH IP bucket uses the forwarded client IP.
- Local checks: `npm run check` pass (594 tests). dnsdist syntax gate is `dnsdist --check-config` in `deploy` on `mini`.
- Review: verify-changes, 2 rounds — round 1: 1 low (stale `docs/manual/06-technologies.md` sentence, fixed); round 2: no findings (`.agents/reports/verification-findings.md`). Gate marked. The tail commit's docs hunk (KI-04 S1 text + this status line): reviewer 1 round, no findings (`.agents/reports/review-s1-doc-hunk.md`).
- Pushed: yes (`6bcae45` `rate-limit doh clients by real ip`, plus docs-only `ab6e5c1` + `8e0398d`).
- Deployed: yes — owner `deploy` on mini printed `deployed 6bcae45`; `file-check accept` baseline saved (309 entries); `check` all OK incl. DoH.
- Status: **Done**.

## [2026-11-24 11:38] [nxd] [main] 4e S1 deploy fixes

- Task: roadmap item 4e S1 — fix four silent-failure bugs in `server/deploy.ts` from the security scan (`.agents/reports/security-scan-findings.md`): unknown `after` fails loudly, `pending` written before the copy loop, rollback removes added files/dirs, `parseLinks` skips `#` comments.
- Plan: `.agents/plans/4e-s1-deploy-fixes.md` — approved 2026-11-23 (plan review 1 round, no findings; complexity 5/10 — owner approved same-session implementation).
- Changes: `server/deploy.ts` — `after` validated against the post-action vocabulary right after `parseManifest` (`invalid post-action in server/manifest:` + the bad row, exit 1, in apply/status/dry-run alike); the merged action list is written to `pending` before the copy loop; `restorePrev`/`failValidation` take an `added` list and remove added files/dirs deepest-first; `parseLinks` skips `#` lines; the action dispatch's final `else` throws `NxdError('invalid', 'unknown post-action: …')`. `tests/server/deploy.test.ts` — six new failure-path cases. `docs/manual/02-reference.md` — Finnish deploy paragraph updated (KI-04 was already updated in `ab6e5c1`).
- Local checks: `npm run check` pass (600 tests, +6 new).
- Review: verify-changes, 1 round — no findings (`.agents/reports/verification-findings.md`). Gate marked.
- Pushed: no. Deployed: no.
- Status: in progress — commit next, then owner test steps on `mini` after push (plan file §Test it yourself).
- [ ] commit and push, then owner test steps on `mini` (plan file §Test it yourself)

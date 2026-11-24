## [2026-11-24 13:53] [nxd] [main] 4e pipe() early-exit hang

- Task: roadmap item 4e, second-pass Medium #2 — `pipe()` SIGPIPE teardown + `backup` `tar|age` `timeoutMs`. Plan: `.agents/plans/4e-pipe-sigpipe.md` (complexity 3/10).
- Changes: `core/runtime/exec.ts` `pipe()` destroys the previous stage's stdout (and the merged stderr feeding a dead `dst` under `stderr:'merge'`) when the next stage's child closes/errors or its stdin fails — the writer then dies of SIGPIPE like under bash; same destroy in the spawn-failed `!src || !dst` branch; `core/system/backups.ts` `tar|age` gets `timeoutMs: 600_000`; two new `pipe()` tests (early exit, downstream spawn failure); KI-01 contract states the teardown + per-stage `timeoutMs`, conventions Repo checklist gets the `pipe()`↔`pipeTar` coupling line.
- Local checks: `npm run check` pass (602 tests).
- Review: verify-changes, 2 rounds — round 1: 1 low (checklist line overclaimed `pipeTar` trigger parity, narrowed); round 2: no findings (`.agents/reports/verification-findings.md`). Gate marked.
- Pushed: no.
- Deployed: no — plan test steps are `after push` (`sudo backup`, `sudo file-check` on mini).
- Status: **In progress** — ready to commit; server tests pending after push.

## [2026-11-23 23:26] [nxd] [main] 4e DoH per-client rate limit

- Task: roadmap item 4e, second-pass Medium — `addDOHLocal` gains `trustForwardedForHeader=true` so `MaxQPSIPRule` buckets each real client IP (from Caddy's `X-Forwarded-For`) instead of one shared `127.0.0.1` bucket for all DoH users (`.agents/reports/security-scan-findings.md`).
- Plan: `.agents/plans/4e-doh-rate-limit.md` — approved 2026-11-23 (complexity 2/10 — same-session implementation; plan review skipped per the 1-3 rule).
- Changes: `server/dnsdist/dnsdist.conf` adds `trustForwardedForHeader=true` to `addDOHLocal` + comments on why the trust is safe (loopback listener, Caddy discards client-sent `X-Forwarded-*` and sets the real client IP); `server/caddy/Caddyfile` comment on the same coupling; KI-01/02/03 + conventions (threat model, Repo checklist) and owner manuals `01`/`02`/`06` updated to say the DoH IP bucket uses the forwarded client IP.
- Local checks: `npm run check` pass (594 tests). dnsdist syntax gate is `dnsdist --check-config` in `deploy` on `mini`.
- Review: verify-changes, 2 rounds — round 1: 1 low (stale `docs/manual/06-technologies.md` sentence, fixed); round 2: no findings (`.agents/reports/verification-findings.md`). Gate marked. The tail commit's docs hunk (KI-04 S1 text + this status line): reviewer 1 round, no findings (`.agents/reports/review-s1-doc-hunk.md`).
- Pushed: yes (`6bcae45` `rate-limit doh clients by real ip`, plus docs-only `ab6e5c1` + `8e0398d`).
- Deployed: yes — owner `deploy` on mini printed `deployed 6bcae45`; `file-check accept` baseline saved (309 entries); `check` all OK incl. DoH.
- Status: **Done**.

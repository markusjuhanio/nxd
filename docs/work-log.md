## [2026-11-24 19:52] [nxd] [main] roadmap 4e S4 server config — done

**Objective & Rationale**: roadmap item 4e S4 — the last infra-scan fixes, all server config (plan approved by owner 2026-11-24, 3 plan-review rounds clean; report `.agents/reports/plan-review-s4-server-config.md`).

**Implementation Plan Summary**:
- Access-log masks the `p-<hex>` token + `dns=` value (regexp filters on `request>uri` and `request>headers>Referer`), `nosniff` on `@prof`, `email {env.CADDY_EMAIL}` (value in `/etc/caddy/ovh.env` on mini).
- PowerDNS repo http→https, `.gitignore` `*.env` + `!server/config.env`, `before6.rules` no-LAN-IPv6 comment, SafeSearch Google match → one label.
- New: two `hardening.conf` drop-ins (caddy/dnsdist `ProtectSystem=strict` + `ReadWritePaths`), `server/system/logrotate-nxd` (five cron/deploy logs), three `server/manifest` rows.
- Docs: KI 02/03/04, two `conventions.md` Repo-checklist lines, Finnish owner docs, two new roadmap open items (sshd hardening, log2ram purge).

**Walkthrough Summary**:
- Implemented per the plan; deviations recorded in the plan's Deviations section (Referer masks, new owner test step 5 for `dns=`/Caddy ≥ 2.11, `06-technologies.md` filter sentence, `restart.conf` + `nosniff` rows).
- Independent change review: 2 rounds — round 1 found 4 (mask merge needs Caddy ≥ 2.11, Referer gap, stale `query{delete}` doc, missing `restart.conf`), all fixed; round 2 no findings.

**Evidence**:
- Verified: `git check-ignore -v test.env` → `*.env` rule; `server/config.env` not ignored (tracked file stays addable) — command output this session.
- Verified: `npm run check` all green (tsc + eslint + prettier + `node --test`, 635 tests) — command output this session.
- Verified: change review #2 "no findings" — `.agents/reports/verification-findings.md` this session.
- Verified: `deploy` on mini printed `deployed ca28cbe` — owner output this session. First run failed at `reload:caddy` (`{env.CADDY_EMAIL}` empty in the running daemon — a new env placeholder needs a restart, not a reload); fixed by `systemctl restart caddy.service` + `deploy` retry. New roadmap open item recorded.
- Verified: owner "Test it yourself" steps 1–10 all passed on mini — owner output this session.

**Current Status / TODOs**:
- [x] implementation + local checks + docs
- [x] independent change review (2 rounds, no open findings)
- [x] commit + push (`ca28cbe`), deployed on mini (owner `deploy` output `deployed ca28cbe`)
- [x] owner "Test it yourself" steps 1–10 on mini — all passed
- [x] finalize: roadmap S4 marked done with `ca28cbe`

**Blockers**: None

**Files Modified**: `.gitignore`, `server/caddy/Caddyfile`, `server/apt/dnsdist-21.list`, `server/ufw/before6.rules`, `server/dnsdist/dnsdist.conf`, `server/systemd/caddy.service.d/hardening.conf` (new), `server/systemd/dnsdist.service.d/hardening.conf` (new), `server/system/logrotate-nxd` (new), `server/manifest`, `docs/ki/conventions.md`, `docs/ki/server/02-profiles-and-filtering.md`, `docs/ki/server/03-security-and-networking.md`, `docs/ki/server/04-operations-and-deploy.md`, `docs/manual/02-reference.md`, `docs/manual/03-troubleshooting.md`, `docs/manual/06-technologies.md`, `docs/plans/roadmap.md`, `docs/work-log.md`
**Plan**: `.agents/plans/s4-server-config.md`

**Verification Status**: Verified - No Issues (`.agents/reports/verification-findings.md`, 2 rounds)
**Pushed**: Yes (`ca28cbe`)
**Deployed**: Yes (`ca28cbe` — owner `deploy` output `deployed ca28cbe`)
**Status**: Done
**Git Context**: `ca28cbe` mask log secrets and sandbox the caddy and dnsdist daemons

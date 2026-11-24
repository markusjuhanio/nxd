## [2026-11-24 19:19] [nxd] [main] roadmap 4e S4 server config — implemented, review clean, commit + server tests pending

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
- Unverified: `caddy adapt` (with `CADDY_EMAIL`) + `dnsdist --check-config` gates and all 10 owner server steps — owner runs them on mini after push.

**Current Status / TODOs**:
- [x] implementation + local checks + docs
- [x] independent change review (2 rounds, no open findings)
- [ ] commit + push
- [ ] owner "Test it yourself" steps 1–10 on mini (add `CADDY_EMAIL=` to `/etc/caddy/ovh.env` before deploy)
- [ ] finalize: roadmap S4 marked done with the commit hash

**Blockers**: None

**Files Modified**: `.gitignore`, `server/caddy/Caddyfile`, `server/apt/dnsdist-21.list`, `server/ufw/before6.rules`, `server/dnsdist/dnsdist.conf`, `server/systemd/caddy.service.d/hardening.conf` (new), `server/systemd/dnsdist.service.d/hardening.conf` (new), `server/system/logrotate-nxd` (new), `server/manifest`, `docs/ki/conventions.md`, `docs/ki/server/02-profiles-and-filtering.md`, `docs/ki/server/03-security-and-networking.md`, `docs/ki/server/04-operations-and-deploy.md`, `docs/manual/02-reference.md`, `docs/manual/03-troubleshooting.md`, `docs/manual/06-technologies.md`, `docs/plans/roadmap.md`, `docs/work-log.md`
**Plan**: `.agents/plans/s4-server-config.md`

**Verification Status**: Verified - No Issues (`.agents/reports/verification-findings.md`, 2 rounds)
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-11-24 17:53] [nxd] [main] roadmap 4e S3 small code fixes

**Objective & Rationale**: roadmap item 4e S3 — the infra scan's ~15 small findings: loose input checks, control chars reaching output, non-atomic stats writes, a predictable `collect-evidence` output path, an uncapped blocklist download — plus the owner decision that the DoT name must not reach child argv (`dig +tls` carried the SNI). Plan approved by owner 2026-11-24 (3 plan-review rounds, clean).

**Implementation Plan Summary**:
- Input guards: `validQps` u32 cap, `DOMAIN_RE` proper TLD label + 253-char checks, `validDlPath`/`validProfileSni` on store rows before path/XML/HTML use, `tag_name` shape, contact control bytes rejected, `usage` days 1-3660, `wireName` non-ASCII guard.
- Output strips: `stripNl` in `appendDataAudit`, `stripCtl` on every log-derived `live` emit field (incl. the PTR tag).
- `core/dnsdist/dot.ts` — in-process `node:tls` `dotQuery` replaces both `dig +tls` probes (`why` live answer, `add-profile` DoT test); any failure resolves as no answer.
- Rest: `MOBILECONFIG_FILE` const, `insertOwnDomainRow` → `changes` → `already present`, atomic stats writes, exclusive `collect-evidence` output (+ `.tgz` cleanup on `.sha256` conflict), list cap `list too large` + `insecure redirect`.

**Walkthrough Summary**:
- Implemented per the approved plan; deviations recorded there (`live` also strips the PTR tag, `contact` uses `CONTACT_RE` + `CTL_RE`, `dot.ts` exports wire helpers for tests).
- Tests: new `tests/core/dnsdist/dot.test.ts` (6 tests), ~24 files updated incl. `LIFE_PROFILES` sni fixtures to the real `<16hex>.example.com` shape; 635 tests green.
- Independent change review: 3 rounds — round 1 found 5 (sni unguarded in signed XML, `dotFrame` inside the TLS listener, orphaned `.tgz`, two test-quality items), all fixed; round 2 found a duplicate KI row + missing `bad sni` test, fixed; round 3 no findings.
- Docs: KI modules + `conventions.md` checklist lines, 4 Finnish owner-doc sentences (report `.agents/reports/owner-docs-s3-small-code-fixes.md`), roadmap S3 marked done (commit hash at finalize).

**Evidence**:
- Verified: `npm run check` all green (tsc + eslint + prettier + `node --test`, 635 tests) — command output this session.
- Verified: change review #3 "no findings" — `.agents/reports/verification-findings.md` this session.
- Verified: `deploy` on mini printed `deployed e998af0` — owner output this session.
- Verified: owner "Test it yourself" steps 1-5 all passed on mini (`why` safesearch `yes` + `216.239.38.120`; `add-profile` `DoT test: 172.66.147.243`; `del-profile` cleanup; `lists-update` `14/14 ok`; `live` SUDO/LIMIT event lines rendered) — owner output this session.

**Current Status / TODOs**:
- [x] implementation + local checks + docs
- [x] independent change review (3 rounds, no open findings)
- [x] commit + push (`e998af0`), deployed on mini (owner `deploy` output `deployed e998af0`)
- [x] owner "Test it yourself" steps on mini — all 5 passed
- [x] finalize: roadmap S3 marked done with `e998af0`

**Blockers**: None

**Files Modified**: `core/pure/validate.ts`, `core/pure/doh.ts`, `core/pure/format.ts`, `core/dnsdist/dot.ts` (new), `core/dnsdist/stats.ts`, `core/runtime/context.ts`, `core/store/audit.ts`, `core/store/db.ts`, `core/users/own-domains.ts`, `core/accounts/lifecycle.ts`, `core/cdb/names.ts`, `core/profiles/mobileconfig.ts`, `core/profiles/lifecycle.ts`, `core/checks/domain.ts`, `core/checks/probes.ts`, `core/system/status-page.ts`, `core/system/updates.ts`, `core/system/events.ts`, `core/lists/fetch.ts`, `commands/users/usage.ts`, `commands/users/allow-domain.ts`, `commands/users/deny-domain.ts`, `commands/users/show-profile.ts`, `commands/system/collect-evidence.mts`, `tests/` (~26 files incl. new `tests/core/dnsdist/dot.test.ts`), `docs/ki/conventions.md`, `docs/ki/core/01-shared-core.md`, `docs/ki/server/02-profiles-and-filtering.md`, `docs/ki/server/03-security-and-networking.md`, `docs/ki/server/05-monitoring-and-cli.md`, `docs/manual/01-manual.md`, `docs/manual/02-reference.md`, `docs/manual/03-troubleshooting.md`, `docs/plans/roadmap.md`, `docs/work-log.md`
**Plan**: `.agents/plans/s3-small-code-fixes.md`

**Verification Status**: Verified - No Issues (`.agents/reports/verification-findings.md`, 3 rounds)
**Pushed**: Yes (`e998af0`)
**Deployed**: Yes (`e998af0` — owner `deploy` output `deployed e998af0`)
**Status**: Done
**Git Context**: `e998af0` `harden inputs and stop leaking the dot sni to child argv`

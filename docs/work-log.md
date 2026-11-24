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

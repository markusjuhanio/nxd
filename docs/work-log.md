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
- Unverified: the 5 owner "Test it yourself" steps on `mini` (after push) — plan's section, one per message.

**Current Status / TODOs**:
- [x] implementation + local checks + docs
- [x] independent change review (3 rounds, no open findings)
- [ ] commit + push
- [ ] owner "Test it yourself" steps on mini (5, after push)
- [ ] finalize: roadmap S3 commit hash + work-log done

**Blockers**: None

**Files Modified**: `core/pure/validate.ts`, `core/pure/doh.ts`, `core/pure/format.ts`, `core/dnsdist/dot.ts` (new), `core/dnsdist/stats.ts`, `core/runtime/context.ts`, `core/store/audit.ts`, `core/store/db.ts`, `core/users/own-domains.ts`, `core/accounts/lifecycle.ts`, `core/cdb/names.ts`, `core/profiles/mobileconfig.ts`, `core/profiles/lifecycle.ts`, `core/checks/domain.ts`, `core/checks/probes.ts`, `core/system/status-page.ts`, `core/system/updates.ts`, `core/system/events.ts`, `core/lists/fetch.ts`, `commands/users/usage.ts`, `commands/users/allow-domain.ts`, `commands/users/deny-domain.ts`, `commands/users/show-profile.ts`, `commands/system/collect-evidence.mts`, `tests/` (~26 files incl. new `tests/core/dnsdist/dot.test.ts`), `docs/ki/conventions.md`, `docs/ki/core/01-shared-core.md`, `docs/ki/server/02-profiles-and-filtering.md`, `docs/ki/server/03-security-and-networking.md`, `docs/ki/server/05-monitoring-and-cli.md`, `docs/manual/01-manual.md`, `docs/manual/02-reference.md`, `docs/manual/03-troubleshooting.md`, `docs/plans/roadmap.md`, `docs/work-log.md`
**Plan**: `.agents/plans/s3-small-code-fixes.md`

**Verification Status**: Verified - No Issues (`.agents/reports/verification-findings.md`, 3 rounds)
**Pushed**: No
**Deployed**: No
**Status**: In progress
**Git Context**: None

## [2026-11-24 15:26] [nxd] [main] roadmap 4e S2 bundle fixes

**Objective & Rationale**: roadmap item 4e S2 — the infra scan showed two publishers at once can delete the live bundle version and a failed store reload was never retried.

**Implementation Plan Summary**:
- Shared pid-file lock in `core/runtime/fsx.ts` (`acquireFileLock`/`withFileLock`, dead-pid reclaim, own-pid release) — `.publish.lock` serializes publishes, `deploy.lock` serializes non-`status` deploy runs.
- `maintenance()` sets `loadedVersion` only on `v == nil` or three successful reloads → a failed reload retries next tick.
- Carried bundle members are re-hashed for the MANIFEST from the staged copy, not trusted from the old manifest.

**Walkthrough Summary**:
- Implemented exactly per the approved plan `.agents/plans/s2-bundle-fixes.md`; a scout confirmed no writer exists outside `bundle.ts`/`deploy.ts` for the two locked dirs.
- New `tests/core/runtime/fsx-lock.test.ts` (6 tests), 3 bundle + 3 deploy test additions, `deadPid` helper in `tests/helpers.ts`; KI docs + one Finnish owner-doc sentence updated.
- `npm run check` passes (620 tests); `luac` not installed locally — the one-line Lua change reviewed by the independent review instead.

**Evidence**:
- Verified: `npm run check` all green (tsc + eslint + prettier + `node --test`, 620 tests) — command output this session.
- Verified: docs diff read against the new code — file read this session.
- Unverified: `luac -p server/dnsdist/dnsdist.conf` — `luac` not installed on the Mac; the deploy's `dnsdist --check-config` gate covers it on the server.

**Current Status / TODOs**:
- [x] implementation + local checks + docs
- [x] independent change review (1 round, no findings)
- [x] commit + push (`035b38e`), deployed on mini (owner `deploy` output `deployed 035b38e`)
- [x] owner "Test it yourself" steps on mini — all 6 passed (busy deploy `another deploy is running` + exit 1, `bundle: unchanged`, `check` `Bundle · v82` OK)
- [x] finalize: S2 marked done in `docs/plans/roadmap.md`

**Blockers**: None

**Files Modified**: `core/runtime/fsx.ts`, `core/cdb/bundle.ts`, `server/dnsdist/dnsdist.conf`, `server/deploy.ts`, `tests/helpers.ts`, `tests/core/cdb/bundle.test.ts`, `tests/server/deploy.test.ts`, `tests/core/runtime/fsx-lock.test.ts` (new), `docs/ki/conventions.md`, `docs/ki/core/01-shared-core.md`, `docs/ki/server/01-architecture-and-flow.md`, `docs/ki/server/04-operations-and-deploy.md`, `docs/manual/02-reference.md`, `docs/plans/roadmap.md`, `docs/work-log.md`
**Plan**: `.agents/plans/s2-bundle-fixes.md`

**Verification Status**: Verified - No Issues (`.agents/reports/verification-findings.md`, 1 round)
**Pushed**: Yes (`035b38e`)
**Deployed**: Yes (`035b38e` — owner `deploy` output `deployed 035b38e`)
**Status**: Done
**Git Context**: `035b38e` `serialize publishes and deploys with a pid-file lock`

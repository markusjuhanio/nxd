## [2026-11-19 12:26] [nxd] [main] 5b-2 public page + commands — done

**Objective & Rationale**: Step 5b-2 of `docs/plans/decisions/2026-11-17-core-commands.md`: `build-public-page`, `public-page`, `public-stats` and `commands` convert to the typed core/commands shape, and hidden error #3 — file errors the bash runs without `set -e` tolerated now throw instead of printing success.

**Implementation Plan Summary**:
- `buildPublicPage(ctx, userArg)` → `{domain, live}` (+`BuildPublicPageResult`); `setPublicPage(ctx, on)` → `{domain}` (+`PublicPageResult`); `publicStats(ctx)` → `void`; `core/system/commands.ts` exports `LIST` only.
- All tolerated `try/catch` drops removed (mkdir/rm/cp/chmod/write/install propagate); template `null` → `NxdError('failed', 'cannot read …')`; both `rmForce` reasons → `NxdError('failed', "rm: cannot remove …")`; kept glob fallbacks (fonts `readdirSync` → `[]` → no-fonts error, `statsDir` → `[]` → `first` = today).
- Commands own args/rendering/exit: `args[0] || 'nxd_public'` default, `on|off` boolean map, `usage` NxdError, exact success lines.

**Evidence**:
- Verified: `npm run check` — 450/450 tests, tsc/eslint/prettier clean (command output).
- Verified: `node commands/system/commands.ts` prints the list, exit 0 (command output).
- Verified: verify-changes round 1 — no findings (`.agents/reports/verification-findings.md`).
- Verified: owner deploy `4bd1bbe` + all 6 "Test it yourself" steps passed on mini/Mac — `commands` list, silent `public-stats.ts` cron path, `built. publish with: public-page on` (page stayed off, resolving the earlier unverified note), `usage: public-page on|off`, `public page on`/`off` at the domain root (pasted output).

**Current Status / TODOs**:
- [x] Implementation per approved plan; `npm run check` green
- [x] KI sync (`01-shared-core` :46/:105/:127, server `06-conventions` :26, server `05-monitoring-and-cli` :189-190)
- [x] verify-changes: round 1 no findings (`.agents/reports/verification-findings.md`)
- [x] HANDOFF → commit `4bd1bbe` → push → owner deploy + "Test it yourself" (all 6 steps passed)
- [x] Finalize marks (roadmap 5b-2, work-log)

**Blockers**: None

**Files Modified**: `core/system/{build-public-page,public-page,public-stats,commands}.ts`, `commands/system/{build-public-page,public-page,public-stats,commands}.ts`, `tests/helpers.ts`, `tests/commands/delegation.test.ts`, `tests/core/system/{build-public-page,public-page,public-stats,commands}.test.ts`, `tests/commands/system/{build-public-page,public-page,public-stats,commands}.test.ts` (new), `docs/ki/core/01-shared-core.md`, `docs/ki/server/{05-monitoring-and-cli,06-conventions}.md`
**Plan**: `.agents/plans/2026-11-19-s5b2-public-page-commands.md`
**Git Context**: main @ 4bd1bbe `implement core/commands split step 5b-2`, pushed; uncommitted: this entry + the roadmap 5b-2 mark

**Verification Status**: Verified - No Issues
**Pushed**: Yes (4bd1bbe)
**Deployed**: Yes (4bd1bbe)
**Status**: Done

## [2026-11-25 22:52] [nxd] [main] Shorten profile credentials to 16 hex

**Objective & Rationale**: owner call — the SNI (and the download path) go back to 16 hex chars so they are easier to read and type by hand; 64 bits stays hard to guess.

**Implementation Plan Summary**:
- Approved plan `.agents/plans/2026-11-25-sni-16-hex.md` — owner also asked for the download path at 16 (plan updated before approval).
- `randomBytes(16)` → `randomBytes(8)` for the SNI and the `p-` download path in `core/profiles/lifecycle.ts` (add-profile, rotate-sni, rotate-download-path); validators already accept 16|32.
- Tests: sni/dl regexes `{32}` → `{16}` in six test files; rotate tests gained `notEqual` vs the fixture value (16-hex fixtures would match the new regex).
- Docs: KI specs + Finnish manual updated — both credentials are 16 hex again (F4-era 32-hex rows stay valid).

**Walkthrough Summary**:
- `addProfile`, `rotateSni` and `rotateDownloadPath` now generate 16-hex credentials (`randomBytes(8)`); `dl` and `sni` use the same length again.
- Stale length comments fixed in `core/pure/validate.ts` and `tests/core/pure/validate.test.ts`.
- KI docs (conventions, core/01, server/01,02,03) and the Finnish manual (02-reference, 06-technologies) now say 16 hex for both credentials; the download-path regexp note says "current 16 / F4-era 32".
- `npm run check` green (tsc, eslint, prettier, 663/663 tests); change review round 1: 4 low findings (two stale comments, one Finnish word form, one weak rotate assertion) — all fixed; round 2 no findings.
- Not committed — waiting for owner approval of the commit message.

**Evidence**:
- Verified: `npm run check` — tsc, eslint, prettier, 663/663 tests — command output this session.
- Verified: change review round 2 no findings — `.agents/reports/verification-findings.md` this session (round 1's 4 low findings fixed).
- Verified: plan check `plan ok`; plan review skipped (complexity 3/10) — `.agents/plans/2026-11-25-sni-16-hex.md` this session.
- Verified: validators accept both lengths — `core/pure/validate.ts:22-24,61-63` read this session.

**Execution Rules**: none beyond conventions.md.

**Current Status / TODOs**:
- [x] Plan approved by owner (2026-11-25)
- [x] Implement the plan (complexity 3/10 — same session)
- [x] Local checks + change review
- [ ] Commit + push; owner server step: `add-profile` shows 16-hex SNI and `p-` path

**Blockers**: None

**Files Modified**: `core/profiles/lifecycle.ts`, `core/pure/validate.ts`, `tests/{core/pure/validate,core/profiles/lifecycle,core/users/lifecycle,commands/users/{add-profile,rotate-sni,rotate-download-path}}.test.ts`, `docs/ki/{conventions,core/01-shared-core,server/{01-architecture-and-flow,02-profiles-and-filtering,03-security-and-networking}}.md`, `docs/manual/{02-reference,06-technologies}.md`, `docs/work-log.md`
**Plan**: `.agents/plans/2026-11-25-sni-16-hex.md`
**Git Context**: None
**Cycle**: Started 2026-11-25 22:52; Finished -; Plan rounds -; Change rounds 2; Owner steps -/1

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-11-25 21:52] [nxd] [main] Rename profile security → threat; add-user creates default + none

**Objective & Rationale**: owner call — `security` is a confusing profile name (it filters threat+dyndns lists); rename it to `threat`, and every new user gets a `none` profile (no filtering) next to `default`. No migration of existing profiles.

**Implementation Plan Summary**:
- Approved plan `.agents/plans/2026-11-25-threat-rename-and-none-default.md` — not started.
- Rename `security` → `threat` in `PROFILE_CATEGORY_SETS`, status-page labels/loop, allow-domain confirm, help text, template FAQ (EN+FI), tests, KIs and Finnish owner docs.
- `addUser` calls `addProfile` twice (`default`, then `none`); `AddUserResult.added` becomes a list; quota pre-check counts +2.
- After push: owner adds `threat` profile to `nxd_public`, deletes `security`, rebuilds the public page (10 server steps in the plan).

**Walkthrough Summary**:
- `security` → `threat` in code, help text, public-page template, tests and docs; `PROFILE_TEXT` labels are now "Threats"/"Uhkien esto".
- `addUser` creates `default` then `none`; `AddUserResult.added` is a list, quota pre-check counts +2 profiles, `add-user` prints each profile's three summary lines.
- `allow-domain` confirm now checks `threat`; `docs/ki/conventions.md` gained the filter-profile-name coupling line.
- `npm run check` green (tsc, eslint, prettier, 663/663 tests); change review round 1 no findings.
- Not committed — waiting for owner approval of the commit message.

**Evidence**:
- Verified: `npm run check` — tsc, eslint, prettier, 663/663 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.
- Verified: plan check `plan ok`; plan review round 2 no findings — `.agents/reports/plan-review-threat-rename-r2.md` this session.
- Verified: `security` is a free-form profile name (only `PROFILE_CATEGORY_SETS` gives it meaning; `none`/unknown already get the empty category set) — `core/lists/sources.ts:97-108`, `core/profiles/lifecycle.ts:143-148` read this session.
- Verified: owner `deploy` printed `deployed f403279` (repo/deployed same hash); all 10 plan test steps passed on `mini`, incl. `add-user` printing both `default` and `none` profile lines, `show-profile … none` OK, public page showing the "Threats" card, and final `check` all OK after a second `file-check accept` (the two profile-uuid files) — owner output this session.

**Execution Rules**: none beyond conventions.md.

**Current Status / TODOs**:
- [x] Plan approved by owner (2026-11-25)
- [x] Implement the plan (complexity 6/10 — new session)
- [x] Commit + push (`f403279`)
- [x] Owner deploy + the plan's 10 "Test it yourself" steps on `mini` (one extra `file-check accept` for the two profile-uuid files)

**Blockers**: None

**Files Modified**: `README.md`, `commands/users/add-user.ts`, `commands/users/allow-domain.ts`, `commands/users/deny-domain.ts`, `core/lists/sources.ts`, `core/system/command-list.ts`, `core/system/status-page.ts`, `core/users/lifecycle.ts`, `core/users/users-cdb.ts`, `docs/ki/conventions.md`, `docs/ki/core/01-shared-core.md`, `docs/ki/server/02-profiles-and-filtering.md`, `docs/ki/server/05-monitoring-and-cli.md`, `docs/manual/01-manual.md`, `docs/manual/02-reference.md`, `docs/plans/api-v1.md`, `docs/product/features.md`, `docs/work-log.md`, `server/public/public-page.template.html`, `tests/commands/users/add-user.test.ts`, `tests/commands/users/allow-domain.test.ts`, `tests/core/system/command-list.test.ts`, `tests/core/users/lifecycle.test.ts`
**Plan**: `.agents/plans/2026-11-25-threat-rename-and-none-default.md`
**Git Context**: `f403279 rename security profile to threat and add none profile`; `main` synced with `origin/main`

**Cycle**: Started 2026-11-25 21:52; Finished 2026-11-25 22:32; Plan rounds 2; Change rounds 1; Owner steps 10/10

**Verification Status**: Verified - No Issues
**Pushed**: Yes (`f403279`)
**Deployed**: Yes (`f403279` — owner output `deployed f403279`, `repo:`/`deployed:` same hash)
**Status**: Done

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
- Committed `2569486`, pushed, deployed on `mini`; owner test showed 16-hex SNI and download path on a scratch profile; scratch user and account deleted.

**Evidence**:
- Verified: `npm run check` — tsc, eslint, prettier, 663/663 tests — command output this session.
- Verified: change review round 2 no findings — `.agents/reports/verification-findings.md` this session (round 1's 4 low findings fixed).
- Verified: plan check `plan ok`; plan review skipped (complexity 3/10) — `.agents/plans/2026-11-25-sni-16-hex.md` this session.
- Verified: validators accept both lengths — `core/pure/validate.ts:22-24,61-63` read this session.
- Verified: deploy + tests on `mini` — owner output this session: `deployed 2569486`, `file-check accept` 315 entries, `check` OK rows (unrelated `lists`/`jobs` warnings), `show-profile t3st_tmp1 default` → `7dffbbc853d34a53.dns.nxd.fi` + `p-52b670ef0aa33554` (both 16 hex), scratch user and account deleted.

**Execution Rules**: none beyond conventions.md.

**Current Status / TODOs**:
- [x] Plan approved by owner (2026-11-25)
- [x] Implement the plan (complexity 3/10 — same session)
- [x] Local checks + change review
- [x] Commit + push (`2569486`)
- [x] Owner server steps: deploy `2569486`, file-check accept + check OK, scratch user `t3st_tmp1` showed 16-hex SNI `7dffbbc853d34a53` and `p-52b670ef0aa33554`, user+account deleted

**Blockers**: None

**Files Modified**: `core/profiles/lifecycle.ts`, `core/pure/validate.ts`, `tests/{core/pure/validate,core/profiles/lifecycle,core/users/lifecycle,commands/users/{add-profile,rotate-sni,rotate-download-path}}.test.ts`, `docs/ki/{conventions,core/01-shared-core,server/{01-architecture-and-flow,02-profiles-and-filtering,03-security-and-networking}}.md`, `docs/manual/{02-reference,06-technologies}.md`, `docs/work-log.md`
**Plan**: `.agents/plans/2026-11-25-sni-16-hex.md`
**Git Context**: `2569486` shorten profile credentials to 16 hex
**Cycle**: Started 2026-11-25 22:52; Finished 2026-11-25 23:04; Plan rounds -; Change rounds 2; Owner steps 5/5

**Verification Status**: Verified - No Issues
**Pushed**: Yes (2569486)
**Deployed**: Yes (2569486)
**Status**: Done

## [2026-11-28 10:07] [nxd] [main] commands list redesign

**Objective & Rationale**: redesign the `commands` output — clearer logical sections, one line per command in `name · description` form like `devin -h`, using the `·` separator the other outputs use.

**Implementation Plan Summary**:
- No plan (Fast mode): rewrite `LIST` in `core/system/command-list.ts` + the golden literal in its test.
- Sections ACCOUNTS, USERS, PROFILES (rotate-*/update-* folded in, matching the KI command dictionary), DOMAIN RULES, CHECKS, DEBUG, SCAN, SYSTEM, HELP; alphabetical inside.
- `commands` lists itself under HELP; the legacy `sudo ` prefix on `backup` dropped (it self-elevates like every root command).

**Walkthrough Summary**:
- Rewrote the two files, `npm run check` green on the first full run (711/711), change review round 1 no findings.
- Owner deployed, `commands` on mini printed the new layout exactly, `check` all green.

**Evidence**:
- Verified: `npm run check` passes — typecheck, lint, prettier, 711/711 — command output this session.
- Verified: change review #1 no findings — `.agents/reports/verification-findings.md` this session.
- Verified: deployed — owner pasted `deployed 1b62c9e`; `commands` on mini printed the redesigned list verbatim; `check` `network OK · machine OK` — owner output this session.

**Execution Rules**: the golden literal in `tests/core/system/command-list.test.ts` pins `LIST` — they change together (Repo checklist).

**Current Status / TODOs**:
- [x] Redesign `LIST` and update the golden test
- [x] Local checks + change review
- [x] Commit/push; owner deploy + server verification

**Blockers**: None

**Files Modified**: `core/system/command-list.ts`, `tests/core/system/command-list.test.ts`, `docs/work-log.md` (this entry)
**Plan**: None
**Git Context**: `1b62c9e redesign commands list grouping and layout`
**Cycle**: Started 2026-11-28 09:55; Finished 2026-11-28 10:07; Plan rounds -; Change rounds 1; Owner steps 2/2

**Verification Status**: Verified - No Issues
**Pushed**: Yes (1b62c9e)
**Deployed**: Yes (1b62c9e)
**Status**: Done

## [2026-11-25 21:21] [nxd] [main] Split nxd-whitelist names out of inspect own rules

**Objective & Rationale**: `inspect` showed the ~80 whitelist allow names inside each profile's `own rules`, hiding the real own rules; now they print once in a separate `whitelist · N` block. Display only — no data or enforcement change.

**Implementation Plan Summary**:
- `inspect` reads `whitelistRules` once and hides whitelist-matching allows (below+name) from each profile's own-rules count/list; one `whitelist · N` block prints after the profile blocks in file order.
- `commands` list text updated (Repo checklist: behavior change → `commands` text); KI + Finnish owner docs updated in the same change.

**Walkthrough Summary**:
- Resumed mid-task: implementation and docs were already in the working tree; ran `npm run check` (green) and corrected the plan's whitelist count to 82.
- Change review round 1: 2 low findings — stale `commands` text (fixed, golden updated) and docs overstating `own rules` provenance (reworded in 4 files); round 2: no findings.
- Committed `0df1ee9`, pushed; owner deployed on `mini` and both test steps passed.

**Evidence**:
- Verified: `npm run check` — tsc, eslint, prettier, 663/663 tests — command output this session.
- Verified: change review round 2 no findings — `.agents/reports/verification-findings.md` read this session.
- Verified: `whitelistRules` on the repo file returns 82 rules — node one-liner this session; the plan's owner-test expectation corrected to `whitelist · 82`.
- Verified: owner `deploy` printed `deployed 0df1ee9`; `file-check accept` → `baseline saved: 315 entries`; `check` all OK (`Jobs · fail lists-update` is an unrelated list-fetch failure from earlier) — owner output this session.
- Verified: owner `inspect nxd_markus` shows `own rules · 1` (only the real `deny cams.imagetwist.com`) and a `whitelist · 82` block in file order — owner output this session.

**Current Status / TODOs**:
- [x] Implementation + KI/manual/`commands` updates
- [x] Local `npm run check` green
- [x] Change review (#1: 2 low findings, fixed; #2: no findings)
- [x] Commit + push (`0df1ee9`)
- [x] Owner deploy on `mini` + the plan's 2 "Test it yourself" steps

**Blockers**: None
**Files Modified**: `commands/checks/inspect.ts`, `core/system/command-list.ts`, `tests/commands/checks/inspect.test.ts`, `tests/core/system/command-list.test.ts`, `docs/ki/core/01-shared-core.md`, `docs/ki/server/02-profiles-and-filtering.md`, `docs/ki/server/05-monitoring-and-cli.md`, `docs/manual/01-manual.md`, `docs/manual/02-reference.md`, `docs/manual/03-troubleshooting.md`, `docs/work-log.md`
**Plan**: `.agents/plans/2026-11-25-inspect-whitelist-split.md`
**Git Context**: `0df1ee9 split whitelist names out of inspect own rules`; `main` synced with `origin/main`

**Cycle**: Started 2026-11-25 20:07; Finished 2026-11-25 21:25; Plan rounds -; Change rounds 2; Owner steps 2/2

**Verification Status**: Verified - No Issues
**Pushed**: Yes (`0df1ee9`)
**Deployed**: Yes (`0df1ee9` — owner output `deployed 0df1ee9`)
**Status**: Done

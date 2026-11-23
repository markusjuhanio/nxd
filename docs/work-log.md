## [2026-11-23 11:21] [nxd] [main] Move server/lists → core/lists/custom

**Objective & Rationale**: the `server/lists/` name suggested it held all blocklists; it holds only the repo-owned ones — moved next to the list code as `core/lists/custom/`.

**Plan**: `.agents/plans/2026-11-23-custom-lists-rename.md` — approved (Size: small), deleted at finalize.

**Implementation Plan Summary**:
- `git mv` the four `nxd-*.txt` files; `server/manifest` row, `deploy.ts` list-check path + error text, tests and code comments follow; docs updated.

**Walkthrough Summary**:
- Fixture fix during implementation: the `server/lists` mkdir also created `repo/server/` for `config.env` — added an explicit `repo/server` mkdir.
- `npm run check` green (583 tests); change review round 1: no findings.

**Evidence**:
- Verified: `grep -rn "server/lists"` clean outside history/scratch; `npm run check` pass — command output this session.
- Verified: commit `0e47fa6` pushed, `git status -sb` clean — command output this session.

**Current Status / TODOs**:
- [x] all done

**Blockers**: None

**Files Modified**: `core/lists/custom/nxd-*.txt` (moved), `server/manifest`, `server/deploy.ts`, `tests/server/deploy.test.ts`, `core/lists/{sources,whitelist}.ts`, `core/system/lists-update.ts`, `docs/ki/{conventions,server/02-profiles-and-filtering}.md`, `docs/manual/02-reference.md`, `docs/work-log.md`

**Git Context**: `0e47fa6` move custom lists from server/lists to core/lists/custom

**Verification Status**: Verified - No Issues
**Pushed**: Yes (0e47fa6)
**Deployed**: No — takes effect on the next server `deploy` run
**Status**: Done

## [2026-11-23 11:04] [nxd] [main] 4d P3 — shared check collectors

**Objective & Rationale**: roadmap 4d task P3 — W6 shared collectors, W7 wildcardCrt, W9 one ratelimit parser, W3 getWhy returns data, Part-6 checkFiles `kind`/`changes` readers.

**Plan**: `.agents/plans/2026-11-23-p3-shared-check-collectors.md` — approved 2026-11-23.

**Implementation Plan Summary**:
- one shared collector each: `wildcardCrt`/`certDays`/`wgPeers`/`caddyEntries` (probes.ts), `checkWindow` (since.ts), `dotSrcIps` (ports.ts), `todayTotals` (stats.ts), `parseRatelimitEntries` (ratelimit.ts), `filesStatusText` (files.ts).
- `getCheck`/`getDetails`/`live`/`sync-dnsdist-cert` rewired onto them; `WhyData` drops `answer`/`reason` (raw `live` + `safeSearch` boolean) — the command builds the sentences.
- `check`/`check-details` Files rows via `kind`/`changes`/`filesStatusText` — no `.text` parse-back outside `file-check`.

**Walkthrough Summary**:
- `npm run check` green (583 tests, tsc/eslint/prettier clean); pinned command output unchanged.
- Change review 3 rounds: round 1 three lows (check.ts cert-days copies, stale files.ts comments, conventions.md attribution — all fixed), round 2 one low (KI row attribution — fixed), round 3 clean.

**Evidence**:
- Verified: `npm run check` green in-repo; review report `.agents/reports/verification-findings.md` (round 3 "no findings").
- Verified (owner, mini): `deploy` → `deployed 72fef74`; `file-check accept` → `baseline saved: 307 entries`; `check` → `Listening · OK`, `Files · OK`, `Services OK (3/3)` — plan steps 1–3 passed.

**Current Status / TODOs**:
- [x] implement + `npm run check` green
- [x] change review — findings fixed through round 3 (clean)
- [x] commit `72fef74` + push
- [x] owner: deploy → `file-check accept` → `check` on mini (plan steps 1–3 passed)

**Files Modified**: 17 files — `core/checks/{check,details,files,ports,probes,since,why}.ts`, `core/dnsdist/{ratelimit,stats}.ts`, `core/system/{live,sync-dnsdist-cert}.ts`, `commands/checks/{check-all,check-details,why}.ts`, `tests/core/checks/why.test.ts`, `docs/ki/{conventions.md,core/01-shared-core.md}`, `docs/work-log.md`

**Git Context**: `72fef74` share collectors across check, details, live and why

**Verification Status**: Verified - No Issues
**Pushed**: Yes (72fef74)
**Deployed**: Yes (72fef74 — owner `deploy` output)
**Status**: Done

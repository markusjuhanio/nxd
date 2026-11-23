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


## [2026-11-23 10:02] [nxd] [main] nxd-whitelist + fi-* → nxd-* rename

**Objective & Rationale**: repo-owned global allow list `server/lists/nxd-whitelist.txt` — every name allowed for every profile of every user (kids/security included) — plus renaming the own lists fi-ads→nxd-ads, fi-scam→nxd-threat, fi-kids→nxd-kids.

**Plan**: `.agents/plans/2026-11-23-nxd-whitelist.md` — approved; implemented, reviewed.

**Implementation Plan Summary**:
- `nxd-whitelist.txt` deploys to `ctx.listsSrcDir`; `whitelistRules(ctx)` parses it with `parseListLine` into `OwnRule[]` allows and `usersCdbEntries(db, globalAllow)` seeds every profile record's rule merge — no dnsdist/decide change, no `lists` row.
- Rename via `LIST_SOURCES` file:// urls only (delete+insert in `lists`, orphan sweep + deploy `--delete` clear the old names).
- Seeded `||nxd.fi^`; edit lands on next `bundle-build` or any store write (`lists-update` republishes `users.cdb`).

**Walkthrough Summary**:
- `npm run check` green (583 tests, tsc/eslint/prettier clean); new whitelist parse + merge tests.
- Plan review 3 rounds (round 3 clean); change review: round 1 two lows (stale `parseListLine` KI row, `seedBundle` fixture parity — both fixed), round 2 no findings.
- Docs synced: KI-02 rows + whitelist paragraph, conventions Repo checklist line, 01-shared-core module rows, KI-05 related_files, 02-reference Finnish section.

**Evidence**:
- Verified: `npm run check` green in-repo; review report `.agents/reports/verification-findings.md` (round 2 "no findings").
- Verified (owner, mini): `deploy` → `deployed e1efac8`, `/opt/nxd/dns/lists/` = `nxd-ads/nxd-kids/nxd-threat/nxd-whitelist` no `fi-*`; `file-check accept` → `baseline saved: 307 entries`; `lists-update` → `15/15 ok` on the nxd-* urls; `bundle-build` → `unchanged` (store write already republished); `why nxd_markus default dns.nxd.fi` → `own allow · *.nxd.fi`, `answer · 84.250.35.253`, `reason · own allow rule`; `inspect` shows `allow *.nxd.fi`; `check` green (`Lists · fetch 15/15`, `Bundle · v72`).

**Current Status / TODOs**:
- [x] implement + rename lists
- [x] `npm run check` green
- [x] change review — findings fixed through round 2 (clean)
- [x] commit `e1efac8` + push
- [x] owner: deploy → `file-check accept` → `lists-update` → `bundle-build` → `why`/`inspect` (`*.nxd.fi` own allow) → `check` — plan steps 1–7 all passed

**Files Modified**: 17 files — `core/lists/{sources,blocklist,whitelist.ts}`, `core/users/users-cdb.ts`, `core/system/bundle-build.ts`, `server/lists/{nxd-ads,nxd-threat,nxd-kids,nxd-whitelist}.txt` (renames + new), `tests/{helpers.ts,core/lists/{sources,whitelist}.test.ts,core/users/users-cdb.test.ts}`, `docs/ki/{conventions.md,core/01-shared-core.md,server/{02-profiles-and-filtering,05-monitoring-and-cli}.md}`, `docs/manual/02-reference.md`, `docs/work-log.md`

**Git Context**: `e1efac8` add nxd-whitelist global allow list (pushed) + finalize commit

**Verification Status**: Verified - No Issues
**Pushed**: With this commit
**Deployed**: Yes (e1efac8 — owner `deploy` output)
**Status**: Done

## [2026-11-23 09:52] [nxd] [main] fi-kids list — remove dead domains

**Objective & Rationale**: delete the 31 unregistered (NXDOMAIN) entries from `server/lists/fi-kids.txt`; the audit showed ~30% of the list blocks names that do not exist.

**Plan**: `.agents/plans/2026-11-23-fikids-cleanup.md` — written, `check-plan.sh` → plan ok, awaiting owner approval.

**Walkthrough Summary**:
- Audited all 109 entries (`dig @1.1.1.1` A/NS + `curl` status): no duplicates; 31 NXDOMAIN, 2 SERVFAIL, 5 registered-but-empty; the rest live → `.agents/reports/fi-kids-domain-audit.md`.
- `Size: small` plan; self PLAN-REVIEW caught one mislisted name (runkkaa.com is live — the dead one is runkkaa.fi); fixed before PLAN-CHAT.
- Local resolver answers REFUSED for these names (own filter active) — audit ran against 1.1.1.1.

**Evidence**:
- Verified: per-domain DNS + HTTP results — `dig`/`curl` output this session, recorded in the audit report.
- Verified: `fi-kids.txt` deploys via `server/manifest:31` and feeds the `adult` category — `core/lists/sources.ts:79`; deploy format check described in `docs/manual/02-reference.md:283`.

**Current Status / TODOs**:
- [x] audit all 109 entries (duplicates, DNS, HTTP)
- [x] plan written, `check-plan.sh` ok, self-reviewed
- [ ] owner approves plan
- [ ] implement deletions (109 → 78 entries)
- [ ] change review, commit + push
- [ ] owner: `deploy` → `file-check accept` → `check`

**Blockers**: None

**Files Modified**: none in-repo yet (`.agents/` scratch only: audit report + plan)
**Git Context**: None
**Verification Status**: N/A
**Pushed**: N/A
**Deployed**: No
**Status**: In progress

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

**Current Status / TODOs**:
- [x] implement + rename lists
- [x] `npm run check` green
- [x] change review — findings fixed through round 2 (clean)
- [ ] commit + push
- [ ] owner: deploy → `file-check accept` → `lists-update` → `bundle-build` → `why`/`inspect` (`*.nxd.fi` own allow) → `check` — plan steps 1–7

**Files Modified**: 17 files — `core/lists/{sources,blocklist,whitelist.ts}`, `core/users/users-cdb.ts`, `core/system/bundle-build.ts`, `server/lists/{nxd-ads,nxd-threat,nxd-kids,nxd-whitelist}.txt` (renames + new), `tests/{helpers.ts,core/lists/{sources,whitelist}.test.ts,core/users/users-cdb.test.ts}`, `docs/ki/{conventions.md,core/01-shared-core.md,server/{02-profiles-and-filtering,05-monitoring-and-cli}.md}`, `docs/manual/02-reference.md`, `docs/work-log.md`

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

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

## [2026-11-23 09:11] [nxd] [main] 4d P5 — stale text and dead code

**Objective & Rationale**: roadmap 4d task P5 — base-check W14 list + Part-6 dead exports, `EXPECTED` rebuilt from the owner's `ss` output, `dns/deploy.sh` re-exec branch dropped (owner decision 2026-11-23).

**Plan**: `.agents/plans/2026-11-23-p5-stale-dead-code.md` — approved, implemented, reviewed.

**Implementation Plan Summary**:
- W14 stale text fixed (confirmPartial, `bundle-build`/`config.cdb`, `unwireName`, `check-all.sh` TOP_EXCLUDE, restore-test cite, debugLog cites, node:sqlite watch condition removed).
- Dead code out: `bin.free`/`bin.grep`, `grepHandler`, `parseAccountRows`/`accountsLua`/`ACCTS_C3Z` → `AccountRow[]` literals, `snapshot`/`Snapshot` unexported, `InspectProfile.missing`, `CheckData` avail fields.
- `EXPECTED` rebuilt to the owner's `ss` list (dropped 8080/5399/67/123/5353); `deploy` drops the pre-S11 `dns/deploy.sh` candidate.
- Docs synced: re-exec trio → pair (conventions, KI-04/06, README guard, manuals 02/06), bin row + parseListLine row in 01-shared-core.

**Walkthrough Summary**:
- `npm run check` green (576 tests; probes test pins a dropped port warning; deploy test pins `no deploy script in checkout` + deploy.sh never spawned).
- Change review: round 1 one low (bin row in 01-shared-core still listed grep/free — fixed), round 2 no findings.

**Evidence**:
- Verified: `npm run check` green in-repo; review report `.agents/reports/verification-findings.md` (round 2 "no findings").
- Verified (owner, mini): `deploy` → `deployed 224affe`; `file-check accept` → `baseline saved: 305 entries`; `check` → `Listening · OK`, `Bundle · v70`, Services OK (3/3) — the only warn is the pre-existing `reboot` note.

**Current Status / TODOs**:
- [x] implement P5
- [x] `npm run check` green
- [x] change review — findings fixed through round 2 (clean)
- [x] commit `224affe` + push
- [x] owner: deploy → `file-check accept` → `check` (`Listening · OK`)

**Blockers**: None

**Files Modified**: 31 files — `core/{cdb/names.ts,checks/{check,files,inspect,machine,probes}.ts,runtime/{bin,cli}.ts,system/{commands,restore-test}.ts}`, `server/deploy.ts`, `tests/**` (10 files), `docs/ki/{conventions.md,core/01-shared-core.md,server/{README,04-operations-and-deploy,06-conventions}.md}`, `docs/manual/{02-reference,06-technologies}.md`, `docs/plans/roadmap.md`

**Git Context**: `224affe` drop dead code and trim the listening-port allowlist (pushed)

**Verification Status**: Verified - No Issues
**Pushed**: Yes (224affe)
**Deployed**: Yes (224affe — owner `deploy` output)

**Status**: Done

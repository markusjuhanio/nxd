## [2026-11-26 09:49] [nxd] [main] lists-update shrink guard + CTI restore

**Objective & Rationale**: owner hit `fail lists-update` on mini — cutting `nxd-ads.txt` from 28 to 13 names tripped the >50% shrink guard (`core/lists/fetch.ts`), which keeps the old file and never updates the stored count. Owner also asked to restore the DNSBunker CTI list (removed 2026-11-23) into threat.

**Implementation Plan Summary**:
- Plan 1 approved + implemented: `.agents/plans/lists-local-shrink.md` — `file://` lists skip the shrink guard entirely; fetched lists fail only when under a third of stored `nameCount` remains (`names * 3 < nameCount`, was `* 2`); tests + 5 doc files.
- Plan 2 approved + implemented 2026-11-26: `.agents/plans/lists-cti-restore.md` — add `https://raw.githubusercontent.com/DNSBunker/CTI/main/adblock.txt` → `threat` in `LIST_SOURCES` (back to 15 urls); test pins size/category counts; docs sync. Built wider than the plan's file list: README, the public-page template and the two feed tables also got their CTI text back — symmetric with removal commit `190364b`, which the plan's docs audit missed.

**Walkthrough Summary**:
- Diagnosed: stored `name_count` 28 vs new 13 → `list shrunk 28 → 13`; the error path keeps the old count so it fails every run; the old 28-name copy stays in the blocklist until fixed.
- Gave owner manual sqlite reset on mini (`name_count=13` + `lists-update` + `check`); no output pasted — unverified whether run.
- Owner chose "Both" (reset now + code fix); then refined the gate: fetched lists fail below 1/3 remaining, not half; own `file://` lists exempt either way.
- Plan 1 implemented: guard `core/lists/fetch.ts:277` = `!local && row.nameCount > 0 && names * 3 < row.nameCount`; tests reworked (30→1 fails, 30→10 boundary ok, `file://` empty and 3→1 both ok); 5 doc files synced; `npm run check` green 665/665; committed `cde57f2` + pushed.
- Change review round 1: 1 low finding (Finnish `edelliseen nimiin` → `edelliseen nimimäärään`, both manual files); round 2 no findings.
- Plan 2 (CTI) presented for owner approval; not started.
- Plan 2 implemented 2026-11-26: `LIST_SOURCES` back to 15 — CTI `adblock.txt` → `threat` in the same slot it held before `190364b`; test pins updated (size 15, threat 4); docs synced — README 15 lists + "CTI feeds", KI-01 `15-url`, KI-02 feed-matrix row (CC0-1.0) + license note, Finnish manual table row + restore sentence + `Alinimet` line, public page EN+FI list paragraphs.
- Plan 2 change review round 1: no findings — `.agents/reports/verification-findings.md`.
- CTI url verified live: HTTP 200, adblock `||name^` format, ~611k entries, header `License: CC0-1.0` (repo LICENSE was GPL-2.0-only, checked 2026-11-08). Old url was `.../domains.txt`; owner gave `.../adblock.txt` — both exist. Re-verified 2026-11-26: 200, 625,741 `||` rules, `License: CC0-1.0` in the file header.

**Evidence**:
- Verified: `npm run check` — tsc, eslint, prettier, 665/665 tests — command output this session.
- Verified: change review round 2 no findings — `.agents/reports/verification-findings.md` this session (round 1's low finding fixed).
- Verified: guard `core/lists/fetch.ts:277` and doc edits — diffs read this session.
- Verified: CTI feed reachable + format — curl this session (200, `||name^` lines, CC0-1.0 header).
- Verified: owner mini steps passed — pasted output this session: `deployed cde57f2`, `baseline saved: 315 entries`, `lists-update` `ok 13` on `nxd-ads.txt` + `lists: 14/14 ok`, `check` `Lists · fetch 14/14` + `Jobs · OK`. The manual sqlite reset is no longer needed.
- Verified: plan 2 `npm run check` green (tsc, eslint, prettier, 665/665) — command output this session.
- Verified: plan 2 change review round 1 no findings — `.agents/reports/verification-findings.md` this session.
- Verified: CTI feed re-checked live 2026-11-26 — curl: HTTP 200, 625,741 `||` rules, `License: CC0-1.0` file header.

**Execution Rules**: none beyond conventions.md. Owner docs are Finnish (finnish-style skill for edited sentences).

**Current Status / TODOs**:
- [x] Diagnose the mini `fail lists-update`
- [x] Plan 1 written, `plan ok`, owner approved 2026-11-25
- [x] Implement plan 1 — fetch.ts + tests + 5 doc files, `npm run check` green, review #2 no findings
- [x] Commit + push `cde57f2`
- [x] Owner mini steps for plan 1 (deploy → file-check accept → `lists-update` → `check`) — pasted output, all pass
- [x] Plan 2 (CTI) approved 2026-11-25, implemented 2026-11-26 — `npm run check` green, change review no findings; commit + push pending owner OK
- [x] Commit + push `0fefcb4` + owner mini steps — pasted output, all pass: `deployed 0fefcb4`, `baseline saved: 315 entries`, `lists-update` `ok 625841` on the CTI url + `lists: 15/15 ok` + `blocklist.cdb: 2481253 names (15 files)`, `check` `Lists · fetch 15/15` + `Jobs · OK`

**Blockers**: None

**Files Modified**: `core/lists/fetch.ts`, `tests/core/lists/fetch.test.ts`, `core/lists/sources.ts`, `tests/core/lists/sources.test.ts`, `README.md`, `server/public/public-page.template.html`, `docs/ki/{core/01-shared-core,server/{02-profiles-and-filtering,05-monitoring-and-cli}}.md`, `docs/manual/{01-manual,02-reference}.md`, `docs/work-log.md`, `.agents/plans/lists-cti-restore.md` (scratch)
**Plan**: `.agents/plans/lists-local-shrink.md` (implemented); `.agents/plans/lists-cti-restore.md` (implemented)
**Git Context**: `cde57f2` loosen lists-update shrink guard; `0fefcb4` restore the dnsbunker cti threat feed
**Cycle**: Started 2026-11-25 23:21; Finished 2026-11-26 10:05; Plan rounds -; Change rounds 3; Owner steps 8/8

**Verification Status**: Verified - No Issues
**Pushed**: Yes (0fefcb4)
**Deployed**: Yes (0fefcb4)
**Status**: Done

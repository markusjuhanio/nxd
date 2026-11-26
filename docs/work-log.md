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
- [ ] Commit + push, then owner mini steps: deploy → `file-check accept` → `lists-update` (expect `ok` for the CTI url + `lists: 15/15 ok`) → `check` (`Lists · fetch 15/15`, `Jobs · OK`)

**Blockers**: None

**Files Modified**: `core/lists/fetch.ts`, `tests/core/lists/fetch.test.ts`, `core/lists/sources.ts`, `tests/core/lists/sources.test.ts`, `README.md`, `server/public/public-page.template.html`, `docs/ki/{core/01-shared-core,server/{02-profiles-and-filtering,05-monitoring-and-cli}}.md`, `docs/manual/{01-manual,02-reference}.md`, `docs/work-log.md`, `.agents/plans/lists-cti-restore.md` (scratch)
**Plan**: `.agents/plans/lists-local-shrink.md` (implemented); `.agents/plans/lists-cti-restore.md` (implemented)
**Git Context**: `cde57f2` loosen lists-update shrink guard
**Cycle**: Started 2026-11-25 23:21; Finished -; Plan rounds -; Change rounds 3; Owner steps 4/8

**Verification Status**: Verified - No Issues
**Pushed**: No (plan-2 change uncommitted)
**Deployed**: Yes (cde57f2)
**Status**: In progress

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

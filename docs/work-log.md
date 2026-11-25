## [2026-11-25 23:21] [nxd] [main] lists-update shrink guard + CTI restore — plans stage

**Objective & Rationale**: owner hit `fail lists-update` on mini — cutting `nxd-ads.txt` from 28 to 13 names tripped the >50% shrink guard (`core/lists/fetch.ts`), which keeps the old file and never updates the stored count. Owner also asked to restore the DNSBunker CTI list (removed 2026-11-23) into threat.

**Implementation Plan Summary**:
- Plan 1 approved: `.agents/plans/lists-local-shrink.md` — `file://` lists skip the shrink guard entirely; fetched lists fail only when under a third of stored `nameCount` remains (`names * 3 < nameCount`, was `* 2`); tests + 5 doc files.
- Plan 2 written, NOT yet approved: `.agents/plans/lists-cti-restore.md` — add `https://raw.githubusercontent.com/DNSBunker/CTI/main/adblock.txt` → `threat` in `LIST_SOURCES` (back to 15 urls); test pins size/category counts; docs sync. Run its mini tests after plan 1's deploy (count is 15 only then).

**Walkthrough Summary**:
- Diagnosed: stored `name_count` 28 vs new 13 → `list shrunk 28 → 13`; the error path keeps the old count so it fails every run; the old 28-name copy stays in the blocklist until fixed.
- Gave owner manual sqlite reset on mini (`name_count=13` + `lists-update` + `check`); no output pasted — unverified whether run.
- Owner chose "Both" (reset now + code fix); then refined the gate: fetched lists fail below 1/3 remaining, not half; own `file://` lists exempt either way.
- CTI url verified live: HTTP 200, adblock `||name^` format, ~611k entries, header `License: CC0-1.0` (repo LICENSE was GPL-2.0-only, checked 2026-11-08). Old url was `.../domains.txt`; owner gave `.../adblock.txt` — both exist.

**Evidence**:
- Verified: guard code `core/lists/fetch.ts:276` + `file://` handling — file read this session.
- Verified: catalog/test/doc touchpoints — grep this session (`sources.ts`, `sources.test.ts`, KI core/01 + server/02 + server/05, manual 01 + 02).
- Verified: CTI feed reachable + format — curl this session (200, `||name^` lines, CC0-1.0 header).
- Unverified: owner ran the sqlite reset on mini — no pasted output; check the `lists-update`/`check` output next session.

**Execution Rules**: none beyond conventions.md. Owner docs are Finnish (finnish-style skill for edited sentences).

**Current Status / TODOs**:
- [x] Diagnose the mini `fail lists-update`
- [x] Plan 1 written, `plan ok`, owner approved 2026-11-25
- [ ] Implement plan 1 (complexity 2/10 — same session): fetch.ts condition + comment, fetch.test.ts rework, 5 doc files; `npm run check`; change review; HANDOFF
- [ ] Present plan 2 (CTI) for approval, then implement on approval
- [ ] Owner mini steps per each plan's "Test it yourself" (deploy → file-check accept → lists-update → check)

**Blockers**: None

**Files Modified**: `.agents/plans/lists-local-shrink.md`, `.agents/plans/lists-cti-restore.md` (scratch), `docs/work-log.md`
**Plan**: `.agents/plans/lists-local-shrink.md` (approved); `.agents/plans/lists-cti-restore.md` (awaiting approval)
**Git Context**: none this session (last `2569486`)
**Cycle**: Started 2026-11-25 23:21; Finished -; Plan rounds -; Change rounds -; Owner steps 0/-

**Verification Status**: Not Verified
**Pushed**: N/A (no commits yet)
**Deployed**: Not needed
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

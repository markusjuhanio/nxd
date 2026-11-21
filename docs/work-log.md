## [2026-11-21 09:56] [nxd] [main] roadmap 2b A5 why/inspect on CDB files — done

**Objective & Rationale**: Roadmap 2b stage A task A5 of 5: `why` reads the generated CDB bundle (`users.cdb` + `blocklist.cdb`) instead of Pi-hole; new `inspect` shows one user's `users.cdb` record. Plan `.agents/plans/2026-11-21-a5-why-inspect.md` — approved by owner 2026-11-21. Pi-hole stays the live blocker; read-only change.

**Implementation Plan Summary**:
- `currentCdb(ctx, name)` opens `<bundleDir>/current/<name>` (`not-found` on missing); `core/cdb/decide.ts` is the single domain-decision definition — `blocklistMask` (exact unions both bytes, first proper-ancestor hit's `below` only), `ownRuleMatches`, `domainDecision` (own allow → own deny → blocklist ∩ profile set → allowed), `userRecordFor` (DoH path, then lowercase DoT SNI, user+profile must match).
- `why` keeps live DoT `dig` + SafeSearch, sources policy rows from the bundle (`categories`/`lists`/`reason` = bundle decision; `answer` live — disagreement is the stage-C drift signal); Pi-hole API `search` removed, `gravity.db` untouched. `inspect <user> [profile]` prints `users.cdb` records (categories, own rules, account, limits, debug, stats, profile no — never paths/SNIs); `record · missing` is data.
- Registered in `server/links` + `commands` list; tests seed real CDBs via `seedBundle`/`blkEntry`/`ownRows` in `tests/helpers.ts`; KI (`conventions`, core/01, server/02+05+06) and owner manuals updated.

**Walkthrough Summary**:
- Implemented code + tests + docs in one pass; `npm run check` green (640 tests).
- Change review: 6 rounds, 9 low findings all fixed (docs tense/consistency, `ruleText` dedup → `ownDomainShown`, test-helper dedup → `helpers.ts`, stale "nothing reads the bundle" claims); round 6 clean.

**Evidence**:
- Verified: `npm run check` (tsc + eslint + prettier + 640 tests) green on the final tree — command output this session.
- Verified: change review #6 `no findings` — `.agents/reports/verification-findings.md`.
- Unverified: none — all five plan test steps passed on mini with owner-pasted output (`inspect nxd_markus`, `inspect nxd_markus default`, `why nxd_markus default doubleclick.net`, `why nxd_public kids www.google.com`, `why nxd_markus default example.com`); `pihole -q doubleclick.net` confirmed the name is own-deny-only (0 adlists), so `lists · -` + `reason · own deny rule` is the correct bundle decision.

**Execution Rules**: Pi-hole remains the live blocker — no dnsdist/stage-C switch in this task; `inspect` never prints DoH paths or DoT names; a missing `users.cdb` record is drift (`why` errors, `inspect` shows `missing`).

**Current Status / TODOs**:
- [x] Implementation, tests, KI + owner-doc updates
- [x] `npm run check` green; change review clean (6 rounds)
- [x] Commit `f56317c` + push; deploy to mini (`deployed f56317c`, `file-check accept` + `check` OK)
- [x] Owner server tests — all 5 plan steps passed

**Blockers**: None

**Files Modified**: `core/cdb/{bundle,decide}.ts`, `core/checks/{why,inspect}.ts`, `commands/checks/{why,inspect}.ts`, `core/pihole/api.ts`, `core/system/commands.ts`, `server/links`, `tests/helpers.ts` + 6 test files, `docs/ki/{conventions,core/01-shared-core,server/02,server/05,server/06}`, `docs/manual/{01,02,03}`
**Plan**: `.agents/plans/2026-11-21-a5-why-inspect.md`
**Git Context**: `f56317c` `add inspect and cdb-backed why` (pushed); work-log + roadmap mark in the finalize commit

**Verification Status**: Verified - No Issues (change review #6: no findings; rounds 1–5 = 9 low findings, all fixed; owner server tests 5/5 passed)
**Pushed**: Yes (f56317c)
**Deployed**: Yes (f56317c — owner `deploy` output + `file-check accept`/`check` OK)
**Status**: Done

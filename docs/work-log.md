## [2026-11-21 14:55] [nxd] [main] roadmap 2b stage C1 dnsdist switch — plan approved, not started

Plan: `.agents/plans/2026-11-21-c1-dnsdist-switch.md` — approved by owner 2026-11-21 (2 plan-review rounds, round 2 clean; 14 findings fixed). Implementation starts in a new session. Stage C was split owner-approved into C1 (this switch) + C2 (removal, waits for the C1 window); the test window is a few hours with jobs run manually. C1: `config.cdb` joins the bundle (`_ip`, SafeSearch IPs, debug expiries, `statkeys`); `users.cdb` gains `u/<user>/<profile>` alias keys; `dnsdist.conf` rewritten (per-thread FFI → native CDB lookups → short shared-Lua counters/buckets, CNAME-target uncloak on responses, unbound `:5335` upstream, no ECS); `:53` listeners on loopback/LAN/VPN with binds `u/nxd_markus/default` (loopback+LAN+VPN) and `u/nxd_tv/default` (TV box /32); `mini`/`pi.hole`/`*.lan` answered by unbound `local-names.conf`; `check` gains a `Bundle` row; the `pihole -g` cron line goes. Open: the TV box's LAN IP for its `/32` bind. Roadmap + decision doc record the split — commit `6e7a8d6`.

## [2026-11-21 11:08] [nxd] [main] roadmap 2b bundle-compare — pre-stage-C gate

**Objective & Rationale**: Roadmap 2b "Compare script (before stage C)": ask a sample of names from every list plus all own rules from Pi-hole directly and from the new CDB decision for each profile; every difference is explained or fixed before the stage-C switch. Plan `.agents/plans/2026-11-21-bundle-compare.md` — approved, r3 plan-review exists.

**Implementation Plan Summary**:
- New `bundle-compare [names-per-list]` command (default 150/list): deterministic stride sample per `lists` row via the generator's own `parseListLine` (now exported) + every `own_domains` name; each name probed as `<name>` and `nxdcmp.<name>`.
- Pi-hole side = real `dig @127.0.0.1:53 +subnet=<ecs>/32` (32 in flight, dead-Pi-hole preflight); CDB side = `userRecordFor`+`domainDecision` on the live `current` bundle — only for profiles dnsdist would register (valid ECS + `path`/`sni`), others counted `refused`; missing `users.cdb` records counted and skipped.
- Drift = `lists`/`own_domains` row-set diffs vs `readListsImport`/`readOwnImport` + their `skipped.noncanonical`/`invalid`; `0.0.0.0` answer = blocked (shared convention with `why`). Exit 1 on any differ/error/drift/missing record/missing list file. Read-only.
- Registered in `server/links` + `commands` list + golden test; KIs (conventions, core/01, server/02+05+06) and Finnish owner manuals updated.

**Walkthrough Summary**:
- Implemented core + command + tests in one pass; `npm run check` green (657 tests).
- Change review: 3 rounds, 4 low findings all fixed — `bundle:` version now read with the compared CDBs (mid-run publish cannot relabel), KI-05 bullet output wording corrected twice (invented `coverage` label, capped drift/error examples), Finnish `verdictit`/`numeroidaan` → `tulokset`/`lasketaan`.

**Evidence**:
- Verified: `npm run check` (tsc + eslint + prettier + 657 tests) green on the final tree — command output this session.
- Verified: change review #3 `no findings` — `.agents/reports/verification-findings.md` (rounds 1–2 = 4 low findings, all fixed).
- Verified: owner mini runs — `bundle-compare 20` twice + full `bundle-compare` (outputs pasted in session); manual `dig` probes against unbound/Pi-hole confirming each class.

**Execution Rules**: read-only — no store/bundle/list/audit writes; a `differ`/`drift`/`error` line is a finding to explain or fix, not a tool bug; stage C waits for a clean (exit 0) run.

**Current Status / TODOs**:
- [x] Implementation, tests, KI + owner-doc updates
- [x] `npm run check` green; change review clean (3 rounds)
- [x] Commit `a0d12f9` + push
- [x] Deploy to mini (`deploy status`: repo/deployed `a0d12f9`, `file-check accept` + `check` OK)
- [x] Owner test step 1 `bundle-compare 20` — ran, exit 1 with findings (the gate working): ~100 `cats threat` diffs all on `nxd_public/ads`, ~40 `deny` diffs, `searx.netzspielplatz.de` blocked-by-Pi-hole-only, 32 SERVFAIL/timeout errors, drift 0
- [x] Finding 1 fixed: owner decided `ads` profile = ads only (was identical to `default`) — `PROFILE_CATEGORY_SETS` `ads` → `{ads}`, fi-scam stale `ads` group dropped from KI-02 + manual — `57d28ec`, deployed, `bundle-build` v8, re-run differ 149→41 (review #5 clean)
- [x] `deny` class explained via `own-domains-import`: Pi-hole group-scoped admin denies vs store `service` flattening. Owner chose service=all-profiles as intent (Pi-hole links left as-is — Pi-hole is temporary); manual updated
- [x] iCloud class fixed: `mask.icloud.com`/`mask-h2.icloud.com` moved to `fi-kids.txt` (adult cat = kids-only, survives re-import) — `c8d7df3`; gravity domainlist rows 94/95 deleted, `own-domains-import apply` → service 14, bundle v11; diffs gone in compare
- [x] CNAME-uncloak class confirmed by digs: `searx.netzspielplatz.de`→`j19.planetexpress.cc`, `nxdcmp.starten-terzor.wixstudio.com`→`username.wix.com`, both targets `0.0.0.0` in Pi-hole — Pi-hole blocks CNAME targets, CDB sees query name only. Owner decided stage C implements target checking (already in decision doc — shared-Lua `RecordsTypeCountRule` + `lookupSuffix`)
- [x] SERVFAIL/exit-9 errors explained: unbound returns SERVFAIL directly (dead/DNSSEC-bogus upstream names); timeouts = load on the 32-way dig storm — environmental, identical post-switch
- [x] Full `bundle-compare`: 30,208 pairs, differ 47 (25 accepted deny + ~22 CNAME-uncloak), errors 327, drift 0 — every difference explained → gate criterion met

**Blockers**: None

**Files Modified**: `core/system/bundle-compare.ts`, `commands/system/bundle-compare.ts`, `core/lists/{blocklist,sources}.ts`, `core/cdb/bundle.ts`, `core/system/commands.ts`, `server/links`, `server/lists/fi-kids.txt`, `tests/{core,commands}/system/bundle-compare.test.ts`, `tests/core/system/commands.test.ts`, `docs/ki/{conventions,core/01-shared-core,server/02,server/05,server/06}`, `docs/manual/{01,02}`
**Plan**: `.agents/plans/2026-11-21-bundle-compare.md`
**Git Context**: `a0d12f9` `add bundle-compare pihole-vs-cdb gate`, `57d28ec` `fix ads profile category set`, `c8d7df3` `move icloud relay block into fi-kids list` (all pushed); work-log entry rides the finalize commit

**Verification Status**: Verified - No Issues (change review #3: no findings; rounds 1–2 = 4 low findings, all fixed; ads-fix review #5 clean; owner mini runs + manual digs confirm every remaining diff class)
**Pushed**: Yes (a0d12f9, 57d28ec, c8d7df3)
**Deployed**: Yes (a0d12f9, 57d28ec, c8d7df3 — owner `deploy` outputs; bundle v11 live)
**Status**: Done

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

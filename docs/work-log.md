## [2026-11-21 20:51] [nxd] [main] roadmap 2b stage C2-1 pihole code out — implemented

**Objective & Rationale**: Roadmap 2b stage C2-1 — the Pi-hole application path out: `core/pihole/` (7 files), `core/users/ecs.ts`, `core/system/bundle-compare.ts` and the five dead commands (`who-ecs`, `sync-pihole-clients`, `own-domains-import`, `lists-import`, `bundle-compare`) deleted; own-domain writes go store-only. Plan `.agents/plans/2026-11-21-c2-1-pihole-code-out.md` — approved 2026-11-21 (3 plan-review rounds, round 3 clean; 18 findings fixed). Stage C2 was split owner-approved into C2-1 (this task) + C2-2 (ECS/generated `.lua`/`data-import` out) + C2-3 (ops cleanup + owner uninstalls Pi-hole).

**Implementation Plan Summary**:
- Own-domain logic moved to `core/users/own-domains.ts`, store-only: every write is `writeStore` (`files: []`) over `own_domains`; `users.cdb` re-embeds on the same commit (live ~1 s via the bundle watcher).
- New `service` own-domain target (`level='service'`, `target=''`): `deny-domain`/`del-domain`/`show-domains` accept it, `allow-domain service` refuses `invalid`; `service` reserved as a user name at both creation points (`addUser` name check, `addProfile` new-user branch `*_service` id check).
- Lifecycles drop `piApi`/group/`reloadlists`: `del-profile`/`del-user`/`del-account` drop their level's `own_domains` rows unconditionally (`ownStoreDrop`); `show-user`/`show-profile` lose the `Pi-hole group` output and go synchronous.
- `lists-update` gains the catalog sync (`syncListRows`, `ctx.listSources` hook): missing urls inserted, departed urls deleted, categories updated without resetting fetch status — `lists-import`'s replacement.

**Walkthrough Summary**:
- Implemented code + tests + all KIs/Finnish owner docs; `npm run check` green (609 tests).
- Test failure-injection rework: bundle publish stages via `install` spawns (not `cp`); own-domain drops can be bundle no-ops once no profile record remains — post-commit publish failures tested via missing `limits.lua`/second-profile `users.cdb` installs; `ExecError` propagates the child exit code (9, not 1).
- verify-changes round 1: 6 low findings fixed (stale comments, inverted `service`-shadowing direction, `piholeApiPass` citation, `show-domains` degraded-output claim, owner-doc folder list). Round 2: 1 low (`head -n 4` bash citation restored). Round 3: clean.
- Stale-reference sweep: remaining `pihole`/`gravity` references are intentional C2-3 scope (checks, backup, deploy, bin paths).

**Evidence**:
- Verified: `npm run check` (tsc + eslint + prettier + 609 tests) green on the final tree — command output this session.
- Verified: `git status` shows the full delete set (`core/pihole/` 7 files, `ecs.ts`, `bundle-compare.ts`, 5 commands + their tests); `core/users/own-domains.ts` + `tests/core/users/own-domains.test.ts` new — command output this session.
- Verified: `service` target resolves before user lookup (`own-domains.ts:58`, `show-domains.ts:47`); `allow-domain service` throws `invalid` (`allow-domain.ts:38-39`); writes go through `writeStore` with `files: []`; `usersCdbEntries`/`ruleApplies` level reach unchanged (`users-cdb.ts:38-58`) — file reads + verifier confirmation.
- Verified: `writeStore` commits the txn then always calls `publishUsersConfigCdb` (`core/store/publish.ts`) — file read this session.
- Verified: `syncListRows` insert/delete/update semantics and `listsUpdate` running it before the fetch loop (`db.ts:736-763`, `lists-update.ts:111-128`) — file read + verifier confirmation.
- Unverified: on-mini behavior (bundle publish timing, `dig` outcomes, `check` output) — owner runs the plan's "Test it yourself" steps after deploy.

**Execution Rules**: Pi-hole stays installed+stopped until C2-3 — `checks/gravity.ts`, `backup-infra.ts`, `deploy.ts`, `bin.pihole`/`piholeFtl`, `gravityDb`/`piholeVersions` context fields are intentional leftovers; `check` keeps flagging `services`/`lists` until C2-3. Rollback = `deploy` of the previous commit.

**Current Status / TODOs**:
- [x] Implementation + tests (609) + KIs + Finnish owner docs per plan docs list
- [x] verify-changes clean (3 rounds; 7 low findings fixed)
- [x] Plan "For the owner"/"Test it yourself" match the build
- [ ] Commit + push (message pending owner approval)
- [ ] Deploy to mini + owner runs plan "Test it yourself" (steps 1–15)

**Blockers**: None

**Files Modified**: new `core/users/own-domains.ts`; `core/{users,profiles,accounts}/lifecycle.ts`, `core/users/{users,users-cdb}.ts`, `core/profiles/profiles.ts`, `core/store/db.ts`, `core/system/{lists-update,commands}.ts`, `core/lists/{sources,blocklist}.ts`, `core/pure/{format,validate}.ts`, `core/runtime/context.ts`, `core/cdb/bundle.ts`, 11 `commands/users|system/*.ts`, `server/links`, `tests/*` (incl. new `tests/core/users/own-domains.test.ts`, `tests/helpers.ts`), `docs/ki/*`, `docs/manual/{01,02,05,06}`; deleted `core/pihole/` (7), `core/users/ecs.ts`, `core/system/bundle-compare.ts`, 5 commands + 7 test files
**Plan**: `.agents/plans/2026-11-21-c2-1-pihole-code-out.md`
**Git Context**: tree ahead of `c9455fb` (plan-approval commit, unpushed); C2-1 diff uncommitted

**Verification Status**: Verified - No Issues (verify-changes round 3 clean after 7 low findings fixed)
**Pushed**: No
**Deployed**: No
**Status**: In progress — commit message + owner test on mini pending

## [2026-11-21 15:55] [nxd] [main] roadmap 2b stage C1 dnsdist switch — implemented

**Objective & Rationale**: Roadmap 2b stage C1 — dnsdist answers every DNS client (DoH/DoT + LAN/VPN/loopback `:53`) from the `current` CDB bundle and forwards allowed queries to unbound `:5335`; Pi-hole stopped but installed for rollback until C2. Plan `.agents/plans/2026-11-21-c1-dnsdist-switch.md` — approved 2026-11-21.

**Implementation Plan Summary**:
- `config.cdb` joins the bundle (`ip`, `safe/<target>`, `dbg/<user>`, `statkeys`) via `configCdbEntries`; store commits publish users+config in one version; `safesearch-update`/`data-import republish`/`bundle-build` all publish it; `check` gained a `Bundle` row (loaded vs `current`).
- `users.cdb` gains `u/<user>/<profile>` alias keys (first-wins collisions); `del-profile`/`del-user` refuse profiles referenced in deployed `dnsdist.conf` BINDS (`checkProfileBind`).
- `dnsdist.conf` rewritten: per-thread FFI credential extract (DoH `X-Orig-Path`, DoT SNI, `~` sentinel), BINDS on credential-less plain DNS (TV `192.168.0.159/32` before `/24`), native CDB lookups, Lua counters/buckets/debug/threat-logs, CNAME uncloak on responses, MANIFEST watch reload + `bundle.version` write.
- `local-names.conf` (unbound) answers `mini`/`pi.hole`/`*.lan`/PTR; `pihole -g` cron gone; `lists` deploy action `gravity`→`none`; tmpfiles for `/var/lib/nxd-threats`; 90-day threats sweep inside `trimStats`.

**Walkthrough Summary**:
- Implemented code + server files + tests + all KIs/owner docs in one pass; `npm run check` green (669 tests).
- verify-changes rounds 1-2: 20 findings fixed — real bugs: own-allow never short-circuited the block verdict, CNAME uncloak returned after the first answer record, `/var/lib/nxd-threats` had no retention sweep; rest stale pre-C1 doc lines.
- `reviewer` rounds 3-4 (docs-only): 5 more low findings fixed (doubled word, stale "ennen Pi-holea", dangling ref, two "live truth" role swaps); round 4 clean.
- TV box IP `192.168.0.159` (owner-provided); plan's "For the owner"/"Test it yourself" updated for C1 deviations.
- Committed `2264719`, pushed, deployed to mini; owner test steps 1–4 passed (router DHCP, ufw status, `pihole-FTL` disabled, deploy + `file-check accept` + `check`).
- Owner testing then exposed three production bugs: `/var/lib/nxd` was `0700 root:root` so `_dnsdist` could not traverse to `bundle/` — all three CDB stores loaded empty (`EACCES` stat spam in `journalctl -u dnsdist`, `:53` queries dropped → timeouts); the ufw `_dnsdist` owner REJECT ran before the ESTABLISHED accept, which would reject dnsdist replies to LAN/VPN clients; and dnsdist 2.x's `enableProxyProtocol=true` default on `setLocal`/`addLocal` made plain `:53` frontends PROXY-parse `127.0.0.1` (a PROXY source for the DoH/DoT `setProxyProtocolACL`) — loopback queries dropped as malformed PROXY lines (UDP silence, TCP close). Fixes: `openStore` dir mode `0700`→`0711` traverse-only (db files stay `0600`; bundle subtree already `root:_dnsdist` `0750`/`0640`), ESTABLISHED moved above the owner rules in `before.rules`/`before6.rules` (v6 RH0 output drop kept above ESTABLISHED), `{enableProxyProtocol=false}` on the three `:53` binds (the ACL stays — Caddy's PROXY headers need it), recovery/troubleshooting/KI/roadmap/conventions lines updated; `npm run check` green (669 tests).

**Evidence**:
- Verified: `npm run check` (tsc + eslint + prettier + 669 tests) green on the final tree — command output this session.
- Verified: change review #4 `no findings` — `.agents/reports/verification-findings.md` (post-C1 fix: rounds found the checklist-line gap + stale cites, all fixed); earlier implementation review `.agents/reports/review-c1-dnsdist.md`.
- Verified: owner mini runs — deploy of `2264719`, `ufw status`, `systemctl` states, `ss` listener table, dnsdist journal (`EACCES` on `bundle/current/*.cdb`), `ls -ld /var/lib/nxd` = `drwx------`.
- Verified: owner mini runs — `dig @192.168.0.99` resolves NOERROR end-to-end (unbound + blocklist path live); `dig @127.0.0.1` timeout isolated to PROXY parsing of the `127.0.0.1` ACL source (tcpdump: query arrives, no reply; manual instance identical conf answered REFUSED).
- Verified: owner mini runs after deploying `0406c54` — `dig @127.0.0.1` UDP+TCP and `dig @192.168.0.99` all `NOERROR` with real answers; `check` green (DoH/DoT/DNS/ads/DNSSEC OK, bundle v13).

**Execution Rules**: Pi-hole stays installed+stopped — C2 removal is a separate task; own allow > deny > blocklist order and SafeSearch-before-own-check preserved; rollback = stop dnsdist → start pihole-FTL → deploy old commit (`05-recovery.md`).

**Current Status / TODOs**:
- [x] Implementation + tests + server files (dnsdist.conf, local-names, cron, manifest, tmpfiles)
- [x] KIs + owner docs + plan owner sections; `npm run check` green
- [x] Review gate clean (4 rounds)
- [x] Commit `2264719` pushed + deployed; owner steps 1–4 passed
- [x] Post-deploy bugs fixed (`0711`, ufw ESTABLISHED v4+v6, `enableProxyProtocol=false`), reviewed, committed `0406c54`, pushed, deployed — owner re-ran dig + `check`, all green
- [x] Plan test steps verified on mini: blocked `0.0.0.0` on loopback/LAN/VPN, CNAME uncloak, SafeSearch spoof, `lists-update`→v14 + `bundle.version`, `debug-log` own-deny line, `usage` rows, `backup-infra`, `/var/lib/nxd-threats` tmpfiles dir

**Blockers**: None

**Files Modified**: `core/users/users-cdb.ts`, `core/dnsdist/{safesearch,stats}.ts`, `core/system/{bundle-build,safesearch-update}.ts`, `core/store/{db,publish}.ts`, `core/runtime/context.ts`, `core/checks/check.ts`, `core/{profiles,users}/lifecycle.ts`, `commands/{checks/check-all,system/bundle-build,system/data-import}.ts`, `server/dnsdist/dnsdist.conf`, `server/unbound/local-names.conf` (new), `server/{cron/nxd,manifest,system/tmpfiles-dnsdist-stats.conf,ufw/before.rules,ufw/before6.rules}`, `docs/ki/*`, `docs/manual/{01,02,03,05,06}`, `tests/*` (+2 new test files)
**Plan**: `.agents/plans/2026-11-21-c1-dnsdist-switch.md`
**Git Context**: `0406c54` pushed to `origin/main` + deployed on mini

**Verification Status**: Reviewed - no open findings (verify-changes clean on the proxy-protocol fix); owner-verified on mini (loopback+LAN dig NOERROR, check green)
**Pushed**: `2264719`, `818d6c4`, `0406c54` yes
**Deployed**: `0406c54` on mini
**Status**: Done — C1 switch live and verified; C1 validation window continues, Pi-hole stays installed until C2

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

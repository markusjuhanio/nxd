## [2026-11-18 17:58] [nxd] [main] core/commands split step 2: write side typed (users, profiles)

**Objective & Rationale**: Step 2 of `docs/plans/decisions/2026-11-17-core-commands.md`: the eleven users/profiles write commands become real command mains calling typed lifecycle functions — data out, `NxdError`/`ExecError` on failure — so API phases 2–4 can reuse them. Output preserved except the approved deltas (add-user failure propagation, del-user `confirm` + stderr moves, rate-limit/update-all-profiles exit codes, `randomBytes` for `openssl rand`).

**Implementation Plan Summary**:
- Plan `.agents/plans/2026-11-18-step2-write-side.md` (4 plan-review rounds, 15 findings fixed, 0 open; owner approved).
- New typed write side: `core/profiles/lifecycle.ts` (`addProfile`/`deleteProfile`/three rotates), `core/users/lifecycle.ts` (`addUser`/`deleteUser`/`setUserStats`); `updateProfile` typed in `mobileconfig.ts` (returns `{enddate}` via `certEnddate`); `applyLimit` throws `NxdError` and uses `atomicRewrite` on existing limits.lua.
- Prompts (`confirm`), arg parsing and printing live in the commands; core takes an optional `onRendered`/`onDeleted` progress hook so late rm/cleanup failures can't swallow lines bash already printed; `deleteUser` takes the command's frozen pre-confirm profile list.
- External deps inject through `ctx` hooks (`piFetch`/`dohProbe`/`sleep` + `runner`); the 11 old core command modules and their tests deleted; delegation test 19→8 pairs.

**Walkthrough Summary**:
- All 11 mains rewritten on the `runMain`/`runEntry` template; `add-account`/`del-account` adapted to the throwing `applyLimit`; new command tests under `tests/commands/users/` + data tests under `tests/core/{profiles,users}/lifecycle.test.ts`.
- Plan review initially skipped (ran `check-plan.sh` only) — caught by owner, then 4 review rounds to zero findings before implementation started.
- verify #1: 6 (1 high: `confirmPartial` kept → `confirm`; 5 low incl. missing KI `02` refs + missing core data tests + dead `opensslSeq` rand branch) — all fixed.
- verify #2: 4 low — `stopped.cause` plan text corrected (printing preserves bash parity), rotate update-lines ordering fixed via `onRendered`, `deleteUser` frozen-list param, `updatedProfileLines` doc omission.
- verify #3: 3 low — `deleteUser` `deleted` lines on late failure (fixed via `onDeleted`), stale `openssl rand` claims in KI `02` + owner manual `02-reference.md` (Finnish sentence reworded), misleading `addUser` comment.
- verify #4: no findings. `npm run check` green at the end: tsc/eslint/prettier clean, 385/385 tests.
- Committed `990cd6a`, pushed, deployed on mini; owner ran all 10 "Test it yourself" steps on `990cd6a` — all passed (steps run on throwaway account `a9003ff`/`a9003ff_t2check` since `nxd` was at its user limit; account cleanup left to owner).

**Evidence**:
- Verified: `npm run check` — 385/385 tests pass, tsc/eslint/prettier clean (command output, repeated); all four verifier reports read (`6`, `4 low`, `3 low`, `no findings`); output parity pinned by command tests asserting exact stdout/stderr/exit vs the bash texts.
- Verified: deploy on mini — owner-pasted output `deployed 990cd6a` + `check` all-green after deploy (owner confirmation).
- Verified: mini "Test it yourself" — 10/10 pass per owner-pasted output: add-user 4-line block + limit + show links; rotate-doh-path update/cert/rotated lines; set-stats off+on lines; del-user EOF silent, `n` → `cancelled`, `y` → both deleted lines; rate-limit shows no user row; `del-user ghost_x 2>/dev/null` prints nothing; update-all-profiles re-rendered 8 profiles.

**Execution Rules**: unchanged.

**Current Status / TODOs**:
- [x] Implementation per approved plan; `npm run check` green; change reviews #1–#4 done (6+4+3 findings fixed, #4 clean)
- [x] Docs synced: KI `01-shared-core`/`02`/`05`/`06`, owner manual `02-reference.md` (one Finnish sentence reworded), plan delta list completed
- [x] Commit `990cd6a` + push; decision doc step 2 marked done
- [x] Deploy `990cd6a` on mini + owner's 10 "Test it yourself" steps — all passed

**Blockers**: None

**Files Modified**: `commands/users/` 11 mains (add-profile, add-user, del-profile, del-user, rate-limit, rotate-doh-path, rotate-dot-name, rotate-download-path, set-stats, update-all-profiles, update-profile); `core/` new `profiles/lifecycle.ts` + `users/lifecycle.ts`, modified `accounts/{add,del}-account.ts`, `dnsdist/limits.ts`, `profiles/mobileconfig.ts`, `pure/format.ts`, `runtime/context.ts`; deleted `core/{users,profiles,dnsdist}/` 11 old command modules + their 11 tests; tests: 11 new `tests/commands/users/`, 2 new `tests/core/{profiles,users}/lifecycle.test.ts`, `tests/commands/delegation.test.ts`, `tests/core/{accounts/del-account,dnsdist/limits}.test.ts`, `tests/helpers.ts`; docs: `docs/ki/{core/01-shared-core,server/{02-profiles-and-filtering,05-monitoring-and-cli,06-conventions}}.md`, `docs/manual/02-reference.md`, `docs/plans/{decisions/2026-11-17-core-commands,roadmap}.md`, `docs/work-log.md`, `.gitignore`
**Plan**: `.agents/plans/2026-11-18-step2-write-side.md`
**Git Context**: main @ 990cd6a `implement core/commands split step 2`, pushed

**Verification Status**: Verified - No Issues (4 rounds; 13 findings fixed, final round clean)
**Pushed**: Yes (990cd6a)
**Deployed**: Yes (990cd6a, owner-pasted deploy output)
**Status**: Done

## [2026-11-18 14:03] [nxd] [main] core/commands split step 1: read side typed (users, accounts, usage)

**Objective & Rationale**: Step 1 of `docs/plans/decisions/2026-11-17-core-commands.md`: the six read commands (`show-users`, `show-user`, `show-profile`, `show-account`, `show-accounts`, `usage`) become real command mains calling typed core functions — data out, `NxdError`/`ExecError` on failure — so API phase 1 can reuse them. Output byte-identical except the approved deltas (Q2 stderr, Q3 decimal days, strict Pi-hole group queries).

**Implementation Plan Summary**:
- Plan `.agents/plans/2026-11-18-step1-read-side.md` (3 review rounds, no findings left; owner approved).
- New typed reads: `listUsers`/`getUser` (`core/users/users.ts`), `listAccounts`/`getAccount` (`core/accounts/accounts.ts`), `getProfile` (new `core/profiles/profiles.ts`), `getUsage` (`core/dnsdist/usage.ts` replaces the `usageReport` body).
- Folds per plan: `requireUser` + `luaFields` in `users.ts`; shared `awkNum` + one-regex `fmt` + `qpsText` in `core/pure/format.ts` (`stats.ts`/`ratelimit.ts` import it); octal days dropped.
- Commands keep arg parsing, sorting, printing and `NxdError('usage')` throws; five obsolete `core/**/show-*.ts` modules and their tests deleted; delegation test 25→19 pairs.

**Walkthrough Summary**:
- All six mains rewritten on the `runMain`/`runEntry` template; command tests moved to `tests/commands/users/` pinning exact stdout/stderr/exit; core tests rewritten to assert data + typed errors (`assert.rejects`/`assert.throws`).
- verify #1: 2 low — stale wrapper count at `docs/ki/core/01-shared-core.md:45` (fixed: 19 users/, six non-delegating listed) and a double clock read in `usage` (fixed: `getUsage` returns `windowStart` from its single `nowMs`; the label compares `firstDay`/`windowStart`).
- verify #2: 1 low — the decision doc's step-1 done marker lacks the commit subject; deferred by design, appended when the commit lands (same as step 0).
- `npm run check` green after every fix round (375/375 tests, tsc/eslint/prettier clean).
- Separate same-session task: owner widened the core/commands decision (Q1, 2026-11-18) — all commands convert; step 5 → 5a (checks) / 5b (system + rest); committed `c048fb6`, pushed; 2 review rounds, 1 medium fixed (live.ts part of first-report #4 homed in 5b).
- Optional mini check done: capture script `/tmp/nxd-cap.sh` (six commands + probes `show-profile <user> bogus`, `usage 010`, `usage 08`; names derived from `show-users`/`show-accounts` → `nxd`/`nxd_ilse`/`default`) ran on the new tree → `/tmp/nxd-new`, then `deploy 005a806` → `/tmp/nxd-old`, then `deploy` back to `a1a0dda` + `file-check accept` (327 baseline) + `check` OK. `diff -r`: only the approved deltas — `profile not found` stdout→stderr, `usage 08` error→report, `usage 010` 8→10-day window — plus stats-rollover drift (identical −48/−38/−10 row deltas in both usage windows; stats files changed between captures).

**Evidence**:
- Verified: `npm run check` — 375/375 tests pass (command output, twice); output parity via the moved command tests pinning old text byte-for-byte plus the three approved deltas; both verifier reports read (`2 low`, `1 low`); live output parity on mini — owner-pasted `diff -r` of `/tmp/nxd-old` vs `/tmp/nxd-new` shows only the approved deltas + stats drift, `check` OK on `a1a0dda`.
- Unverified: none.

**Execution Rules**: unchanged.

**Current Status / TODOs**:
- [x] Implementation per plan; local checks green; change reviews #1–#2 done (2 low fixed, 1 low deferred to commit)
- [x] Docs synced: `docs/ki/core/01-shared-core.md`, `docs/ki/server/06-conventions.md`, decision doc step 1 marked done; no owner-manual changes needed (nothing documents the error stream or octal quirk)
- [x] Commit `315cf29` (subject approved; appended to the decision doc's step-1 done line in the same commit) + push
- [x] Optional owner check on `mini` — done: capture + deploy round-trip + `diff -r` shows only the approved deltas + stats-rollover drift (details in Walkthrough)

**Blockers**: None

**Files Modified**: `commands/users/{show-users,show-user,show-profile,show-account,show-accounts,usage}.ts`, `core/users/users.ts`, `core/accounts/accounts.ts`, `core/profiles/profiles.ts` (new), `core/dnsdist/{usage,stats,ratelimit}.ts`, `core/pure/format.ts`, `core/{users,accounts}/show-*.ts` (5 deleted), `tests/commands/users/*.test.ts` (6 new + delegation), `tests/core/{users/users,accounts/accounts,dnsdist/usage,profiles/profiles,pure/format}.test.ts`, deleted 5 `tests/core/**/show-*.test.ts`, `docs/ki/{core/01-shared-core,server/06-conventions}.md`, `docs/plans/decisions/2026-11-17-core-commands.md`, `docs/work-log.md`
**Plan**: `.agents/plans/2026-11-18-step1-read-side.md`
**Git Context**: main @ a1a0dda `log step 1 mini check progress`, pushed; step 1 = `315cf29`

**Verification Status**: Verified - No Issues (2 low fixed; 1 low = commit subject, resolved in 315cf29)
**Pushed**: Yes (a1a0dda)
**Deployed**: Yes (a1a0dda on mini — owner deploy output)
**Status**: Done

## [2026-11-09 03:30] [nxd] [main] Open items: VPS move, opening the service, API ideas

**Objective & Rationale**: One place for the open work after 2026-11-06…09 (licences and legal checks, lists, gravity 4× a day, cache tuning, Pi-hole settings in the repo, dnsdist 2.1, `check` additions). Finished items are in the archived entry of 2026-11-05.

**Implementation Plan Summary**: Order (owner, 2026-11-14): ts-core migration → pre-VPS backlog class A (`docs/plans/pre-vps-backlog.md`) → API v1 → VPS move (provider choice, per-host settings, test server, versioning, backups to the cloud with a restore test); opening the service needs NIS2 clarity, status page and terms of use; API ideas wait for the API.

**Current Status / TODOs**:
- [x] Pre-VPS backlog collected from work-log, archive, plans, KI and owner docs → `docs/plans/pre-vps-backlog.md` (2026-11-14); today's items added: rsyslog logging redesign (replaces save-admin-log), log2ram removal (optional), reboot archiver gap (covered by rsyslog)
- [x] Learning round 2026-11-09 (architecture, filtering, limits, domain/certs, security, backups, troubleshooting); manual fixed: restore never tested (was "tested every few months"), why DoT TLS ends in dnsdist, cron line and PATH, apt repos/pinning/unattended. Next round: repo and deploy, Teknologiat
- [ ] Learning: start the next study session with 2 short review questions on round 1 weak spots: what `check` and the home laptop do not test (route from the internet: DNS/DynHost, router, port forwarding, ufw, ISP); PROXY v2 on one side only breaks all DoH/DoT. Rounds 1 and 1b done 2026-11-09, round 2 pass 1 (repo and deploy, Teknologiat) done 2026-11-10; pass 2 still to do. Weak spots from round 2: TCP handshake vs UDP spoofing, what a certificate check proves (private key), WireGuard keys vs SSH keys, NODATA (NOERROR + empty answer)
- [x] Manual: new section "Epäilty murto" (Valvonta ja vianetsintä): check innocent causes first, cut outside access but keep LAN, save evidence, find the start time (clean backup), reinstall instead of fixing, rotate every secret (table), inform users, NIS2 and GDPR deadlines, log the incident. Evidence script `dns/scripts/system/collect-evidence.sh` (run from the Mac copy: volatile state, dpkg --verify, recent and SUID files, logs, config, checksums; output in /dev/shm). Tested locally and on server 2026-11-11 (package 178M, sha256 OK, contains state/, files/, MANIFEST.sha256). Fixed 2026-11-11: .sha256 file now uses filename only (no absolute path), so `shasum -a 256 -c` works directly on Mac
- [x] Test `collect-evidence.sh` on the server from the Mac copy (scp → `ssh -t … sudo bash /tmp/collect-evidence.sh` → rsync → `shasum -a 256 -c` → delete from /dev/shm and /tmp), following manual "Epäilty murto" step 3; check that the package opens and has state/, files/ and MANIFEST.sha256
- [ ] Pro subscription: "coming soon" note on the page only once decided; needs a business (toiminimi), payments, privacy text for accounts; API and frontend (`app.nxd.fi`) as their own project Lists checked 2026-11-07: all allow paid use (GPL-3.0, MIT, Unlicense); URLhaus removed.
- [ ] Idea, with app.nxd.fi / Pro: per-profile stats longer than 90 days as monthly totals (e.g. 13 months; daily rows still 90 days), privacy text updated at the same time
- [ ] DPA template for business customers (account totals only by default): deferred by owner until the first business customer (base: EU standard contractual clauses 2021/915, GDPR Art. 28)
- [ ] Add future domains (`api`, `frontend`) when implemented
- [ ] VPS move: public page to the root `nxd.fi`, DNS stays on `dns.nxd.fi` (DoH, DoT `*.dns.nxd.fi`, profile downloads); download links on the page become absolute `https://dns.nxd.fi/p-...`; drop DynHost (static IP)
- [ ] VPS move, test setup: home mini stays as a test server, VPS becomes production. Flow: commit → `deploy` + `check` + tests on home → same commit `deploy` + `check` on VPS. Needs: per-host settings file outside the repo (domain e.g. a test subdomain vs `dns.nxd.fi`, DynHost only at home, IPs), hard-coded `dns.nxd.fi` in scripts moved to that file, own subdomain and cert for test, same Debian version on both. Test server has only test users and stays closed (not public, outside NIS2); family moves to the VPS
- [ ] VPS move, versioning: `main` = what the test server runs; a tested version is tagged (e.g. `v1.4`) and only tags go to the VPS; feature branches only for big changes (account app, payments); no release/hotfix branches (fix on `main`, test, tag); rollback = deploy the previous tag. `deploy <commit|tag>` already exists (`deploy.sh:17`); add: on production `deploy` accepts only a tag
- [ ] VPS move, home network: owner chose the whole home network to keep using the home (test) server via the modem's DHCP DNS (modem has no DoT; short test outages at home are acceptable). Devices with their own profile use whatever the profile points to
- [ ] VPS move, backups: test a full restore from backup as part of the move (also on the NIS2 list). Backup contents are restore-tested since 2026-11-12 (`restore-test.sh` on the Mac, both `.gpg` and `.age` pass); a live full restore is still untested. Backups then go to cloud storage instead of (or besides) the USB disk at home, encrypted with age before upload (USB disk is in the same house as the server today)
- [ ] NIS2 / kyberturvallisuuslaki 124/2025: a public recursive resolver is a "DNS service provider" regardless of size (Traficom), natural persons included (NIS2 art. 6(38)); duties: Traficom operator register within 1 month, risk management, incident reports 24 h / 72 h / 1 month (significant = resolver fully down > 30 min, Reg. 2024/2690 art. 5). Service kept closed on purpose for this reason (page off, `nxd_public` profiles unused, only the owner's family on their own profiles). Before opening: owner asks Kyberturvallisuuskeskus whether a small private free service is in scope. Full list in `docs/legal-checklist.md`
- [ ] Status page (before opening; also helps NIS2 outage reporting): uptime and outage history for users. Must be monitored from outside the home server (a page on the same machine disappears with the outage), e.g. on the VPS or an external monitor. Idea: reuse `check` / `details` to write a small status file by cron (like `public-stats.sh` writes `stats.json`) that the outside monitor reads; only service-level results, no user data
- [ ] API phase: "test a domain" on the public page. Answer blocked/allowed per public profile + list name (like `why`), never the IP (would make the page an open resolver over HTTP). Needs strict input validation (no shell), rate limits, no logging, caching. Pi-hole v6 API search could be the base (not checked)
- [ ] API phase: "report a domain" form (scam sites and wrong blocks): spam protection, rate limits, review queue, never auto-block (false reports against legit sites), privacy text for reporter data. Until then reports by email (page has "Report a scam site" since 2026-11-09)
- [ ] Terms of use (before opening to others or charging; `docs/legal-checklist.md` section 5): own page linked from the public page and the order flow; paid customers accept actively (checkbox "I accept the terms and the privacy notice"), a "by using you accept" line alone is not enough and cannot weaken consumers' mandatory rights. Content: nature of the service (best-effort blocking, no guarantee), usage limits, forbidden use, liability limits, termination, disputes (Kuluttajariitalautakunta)
- [x] B2B readiness roadmap (MSP sales, pilot plan, MSP features, legal/commercial sequencing, outreach draft) → `docs/plans/b2b-readiness.md` (2026-11-17)

**Blockers**: None

## [2026-11-18 21:34] [nxd] [main] core/commands split step 4: owner-only account commands typed

**Objective & Rationale**: Step 4 of `docs/plans/decisions/2026-11-17-core-commands.md` (`:263`): the three owner-only account commands (`add-account`, `set-quota`, `del-account`) convert to the typed core/commands shape — the command files keep args, the `del-account` confirm and printing; logic moves to a new typed `core/accounts/lifecycle.ts`. Output stays byte-identical (three failure-path deltas listed in the plan's Limits).

**Implementation Plan Summary**:
- New `core/accounts/lifecycle.ts`: `addAccount` (+`AddAccountResult`, `opts.onCreated` so `account created:` survives an `applyLimit` failure like today), `setAccountQuota`, `deleteAccount`; `accountUsers` helper into `core/users/users.ts`; the three `core/accounts/<cmd>.ts` modules deleted.
- Three `commands/users/*.ts` become real mains (`runEntry`/`NxdError`/`confirm`); `del-account` checks run before the prompt as today.
- Tests: new `tests/core/accounts/lifecycle.test.ts` + `tests/commands/users/<cmd>.test.ts` (exact text/exit); the three command-shape core tests deleted; `delAcctRunner`/`ACCTS_C3Z` hoisted to `tests/helpers.ts`; `delegation.test.ts` loses the `users/` block.
- Docs: `docs/ki/core/01-shared-core.md` (`:46`,`:96`,`:101`), `02-profiles`, `05-monitoring`, `06-conventions`; decision doc + roadmap marked done at finalize.

**Walkthrough Summary**:
- Read the decision doc, all three `core/accounts/*` modules, the commands, tests and doc hits; plan written to `.agents/plans/2026-11-18-step4-account-commands.md`.
- `check-plan.sh` → `plan ok`. Plan review #1 (subagent): 4 findings (3 medium, 1 low) — the lost `account created:` line on `applyLimit` failure, the added `errText` line on the own-drop failure path, a missed doc bullet (`01-shared-core.md:46`), a nonexistent `del-account` row in `05-monitoring`; all fixed in the plan (`onCreated` hook, Limits entries, doc-list corrections).
- Plan review #2 (delta round): no findings.
- Plan approved; implemented as written: `lifecycle.ts` + `accountUsers`, three mains, test split (`delAcctRunner` gained `dropCode` for the own-drop ExecError case), `delegation.test.ts` users/ block removed.
- `npm run check` green: tsc/eslint/prettier clean, 398/398 tests; KI docs synced (`01-shared-core` counts 0 `users/`, `accountUsers` + lifecycle rows; `02-profiles`/`05-monitoring` related_files dedup; `06-conventions` 23→20).
- verify-changes #1: 1 low — a third mid-confirm delta was undocumented (row removed or user added between prompt and write now exits 1 with `unknown account`/`still has users` instead of printing `deleted.`); fixed in the plan's Limits — a docs gap, not code.
- Committed `ac3c128`, pushed, deployed on mini; owner ran all 8 "Test it yourself" steps — all passed.
- Finalized: decision doc step 4 marked done + commit subject, roadmap item 1 → steps 0–4 done, heading → 5a–5b.
- Noted mid-session: `docs/legal-checklist.md` moved to `docs/plans/` by the owner (uncommitted; stays out of this commit). Docs review #1 on the move: 5 stale `docs/legal-checklist.md` refs (1 medium, 4 low) — owner deferred.

**Evidence**:
- Verified: `npm run check` — 398/398 tests pass, tsc/eslint/prettier clean (command output this session); verify report read — `.agents/reports/verification-findings.md` (1 low; `npm run check` re-run green in the verifier's temp copy too); repo grep — no imports of the three deleted `core/accounts/*.ts` modules remain.
- Verified: deploy on mini — owner-pasted `deployed ac3c128`, `deploy status` repo and deployed both `ac3c128` + "server is in sync with the repo", `file-check accept` (312 baseline), `check` all green.
- Verified: mini "Test it yourself" — 8/8 pass per owner-pasted output: `account created: t4chk`; `quota for t4chk: 1 users, 1 profiles`; `cancelled` on `n`; `account t4chk deleted.`; `account a9003ff deleted.`; `del-account nxd` refused with `still has users` before the prompt.

**Execution Rules**: unchanged.

**Current Status / TODOs**:
- [x] Plan written, `plan ok`, plan review done (r1: 4 fixed; r2: clean); owner approved
- [x] Implementation per approved plan; `npm run check` green; KI docs synced
- [x] verify-changes #1: 1 low fixed (plan Limits)
- [x] Commit `ac3c128` + push; deploy on mini; owner's 8 test steps — all passed; finalize (decision doc + roadmap done-markers)

**Blockers**: None

**Files Modified**: `commands/users/{add-account,del-account,set-quota}.ts` rewritten; new `core/accounts/lifecycle.ts`, `accountUsers` in `core/users/users.ts`; deleted `core/accounts/{add-account,set-quota,del-account}.ts` + their 3 tests; tests: `tests/helpers.ts` (`ACCTS_C3Z`+`delAcctRunner`), `delegation.test.ts`, new `tests/core/accounts/lifecycle.test.ts` + `tests/commands/users/{add-account,set-quota,del-account}.test.ts`; docs: `docs/ki/{core/01-shared-core,server/{02-profiles-and-filtering,05-monitoring-and-cli,06-conventions}}.md`, `docs/plans/{decisions/2026-11-17-core-commands,roadmap}.md`, `docs/work-log.md` (this entry)
**Plan**: `.agents/plans/2026-11-18-step4-account-commands.md`
**Git Context**: main @ ac3c128 `implement core/commands split step 4`, pushed

**Verification Status**: Verified - No Issues (code: 1 low fixed in the plan, clean)
**Pushed**: Yes (ac3c128)
**Deployed**: Yes (ac3c128, owner-pasted deploy output)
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

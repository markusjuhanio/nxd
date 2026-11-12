## [2026-11-12 12:18] [nxd] [main] Mac-side backup restore test script

**Objective & Rationale**: Backups have never been restored (work-log open items, NIS2 list). Owner runs `restore-test.sh` on the Mac: decrypts a backup into a temp dir, PASS/FAIL-checks everything the restore runbook needs, deletes the temp copy; no server access, no secrets printed. Closes the content-check half of the "test a full restore" TODO (full restore still happens at the VPS move).

**Implementation Plan Summary**:
- Plan: `.agents/plans/2026-11-12-backup-restore-test.md` — SOURCE-BOUND FAIL only where a restore-step file:line consumes the item; everything else INFO.
- `.gpg` → `gpg -d` (passphrase only at gpg's own pinentry prompt); `.age` → `--key <identity-file>`; no key searching.
- Checks: `files.tgz`, teleporter `*.zip`, wholesale `cp -a` tops and named items (`opt/nxd/dns`+`data`+`users.lua`/`limits.lua`, `backup-recipient.txt`, `etc/caddy/Caddyfile`, `etc/pihole`, `etc/dnsdist/dnsdist.conf`, `etc/unbound`, `etc/systemd/system`, `etc/ufw`, `etc/cron.d/nxd`, `etc/resolv.conf`, caddy wildcard certs count-only).

**Walkthrough Summary**:
- Stub test in `mktemp -d` with a throwaway age key (deleted after): full tree → 23 PASS/0 FAIL exit 0; broken tree → named FAILs exit 1; missing `--key`/bad extension → FAIL exit 1; temp dir always removed.
- Owner reported a hang after the last check; traced run showed no block — hardened anyway: `< /dev/null` on every external command so nothing can wait on stdin.
- Owner's real run then failed at decrypt: `< /dev/null` on the gpg line left gpg no terminal ("Inappropriate ioctl", "Bad session key"). Redirect removed from the gpg line only — pinentry needs the tty; all other commands keep `< /dev/null`. Also added the missing `etc/ufw/before.rules` check (consumer `05-recovery.md:71`).
- verify-changes: stale file:line citations after the doc edits → all 19 updated and re-verified; two more passes for the gpg fix and `before.rules` — 0 issues.
- Owner runs on the Mac: `.gpg` backup decrypts via gpg prompt and `.age` backup (`infra-backup-2026-11-12.tgz.age`, key from password manager) via `--key` — owner confirms both passed, 0 FAIL (age: 24 passed). Both backup types restore-tested at content level.

**Evidence**:
- Verified: script logic, FAIL/INFO split, citations — verify-changes stub runs + file:line re-check, `verification-findings.md` (0 issues).
- Verified: `bash -n` clean; shellcheck not installed on this Mac.
- Verified: real decrypt both types — owner ran `.gpg` (gpg prompt) and `.age` (`--key`, password-manager key) on the Mac, all PASS/0 FAIL; teleporter `*.zip` assumption confirmed by the real run.
- Unverified: a full restore onto a live system — by design left for the VPS move.

**Execution Rules**: None changed

**Current Status / TODOs**:
- [x] Owner: ran `restore-test.sh` on both backup types on the Mac — `.gpg` and `.age` (`infra-backup-2026-11-12.tgz.age`, `--key` from password manager), all PASS, 0 FAIL.
- [x] Commit `add backup restore test script`, pushed to `main`.
- [ ] Deploy to `mini` happens with the next normal `deploy` (script rides along via `dns/scripts/` dir entry; inert there).

**Blockers**: None

**Files Modified**: dns/scripts/system/restore-test.sh (new), docs/ki/dns/04-operations-and-deploy.md, docs/ki/dns/06-conventions.md, docs/ki/conventions.md, docs/manual/05-recovery.md, docs/work-log.md
**Plan**: .agents/plans/2026-11-12-backup-restore-test.md
**Git Context**: None if no commits

**Verification Status**: Verified - No Issues
**Pushed**: With this commit
**Deployed**: Not needed (rides along with next deploy; inert on server)
**Status**: In progress

## [2026-11-11 18:16] [nxd] [main] KI sync: no drift since 8f9b0d3

**Objective & Rationale**: `/sync-kis` audit; KI specs must match code (`docs/ki/` > code > docs > work log). Logged as the base for the next sync.

**Implementation Plan Summary**:
- Scope: all commits since last KI sync `8f9b0d3` (2026-11-09 21:44) touching `dns/`; `api/` and `clients/` still absent (Planned in `docs/ki/README.md`).

**Walkthrough Summary**:
- who-ecs commits (`dee160b`, `39cdd68`, `72d036f`): KI-DNS-05 line 121 already documents `who-ecs <ip>[/32]`; octet ≤255 tightening contradicts no KI line.
- Own host name answer (`94c901c`): KI-DNS-01 §3.3 updated in the same commit.
- Public page template changes (`3c2cad7`, `8dbe3a5`, `1eaf5c5`): KI-DNS-05 stats grid description still accurate; headings/title not specified in any KI.
- `collect-evidence.sh` sha256 filename-only fix (`aa51f75`): KI-DNS-05 lines 85–89 already consistent.
- Remaining commits are `.agents/`/`docs/workflow.md`/`AGENTS.md` — outside KI scope. Result: no drift, no KI edits.

**Evidence**:
- Verified: no drift — `git log 8f9b0d3..HEAD` file lists + KI module reads this session.

**Execution Rules**: None changed

**Current Status / TODOs**:
- [x] Owner: commit work-log entry (docs-only; no deploy needed) — `5b121b9`, pushed.

**Blockers**: None

**Files Modified**: docs/work-log.md
**Plan**: None
**Git Context**: 5b121b9 log ki sync audit with no drift

**Verification Status**: N/A
**Pushed**: Yes (5b121b9)
**Deployed**: Not needed
**Status**: Done

## [2026-11-09 03:30] [nxd] [main] Open items: VPS move, opening the service, API ideas

**Objective & Rationale**: One place for the open work after 2026-11-06…09 (licences and legal checks, lists, gravity 4× a day, cache tuning, Pi-hole settings in the repo, dnsdist 2.1, `check` additions). Finished items are in the archived entry of 2026-11-05.

**Implementation Plan Summary**: Next is the VPS move (provider choice, per-host settings, test server, versioning, backups to the cloud with a restore test); opening the service needs NIS2 clarity, status page and terms of use; API ideas wait for the API.

**Current Status / TODOs**:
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

**Blockers**: None

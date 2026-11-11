## [2026-11-11 10:36] [nxd] [main] fix evidence script sha256 path

**Objective & Rationale**: test collect-evidence.sh on server per manual, fix .sha256 path issue for local verification

**Implementation Plan Summary**: run script from Mac copy, verify output, fix sed command to remove only the path prefix

**Walkthrough Summary**: tested script successfully, found .sha256 had absolute path, fixed sed command to preserve checksum, retested and verified

**Evidence**:
- Verified: script runs on server, creates 178M package with state/, files/, MANIFEST.sha256 — owner provided output
- Verified: sha256 verification fails with absolute path, succeeds after fix — owner provided output
- Verified: fixed sed command `sed 's|  /dev/shm/|  |'` preserves checksum — owner retested successfully

**Execution Rules**: None changed

**Current Status / TODOs**:
- [x] Test collect-evidence.sh on server from Mac copy
- [x] Fix .sha256 path for local verification
- [x] Verify fix works
- [x] Update work-log

**Blockers**: None

**Files Modified**: dns/scripts/system/collect-evidence.sh, docs/work-log.md
**Git Context**: aa51f75 fix evidence script sha256 path for local verification

**Verification Status**: N/A (no verification-findings.md)
**Pushed**: Yes (aa51f75)
**Deployed**: Not needed (docs-only change)
**Status**: Done

## [2026-11-09 22:10] [nxd] [main] KI sync re-audit: no drift

**Objective & Rationale**: `/sync-kis` re-run after `8f9b0d3`; verify no code changes landed since the last sync.

**Implementation Plan Summary**: Diff `e50ef62..HEAD` over `dns/`, verify KI `related_files` exist, spot-check KI claims.

**Walkthrough Summary**:
- Only `dns/` changes since `e50ef62`: `collect-evidence.sh` + sshd drop-ins — both already covered by `8f9b0d3`.
- All KI `related_files` exist; spot checks match (dnsdist pin 600, evidence output `/dev/shm`, ssh `PasswordAuthentication no`).
- `api/`/`clients/` still plan-only (`docs/plans/api-v1.md`); master index already lists them Planned. No edits needed.

**Current Status / TODOs**:
- [ ] Owner: verify KI edits from `8f9b0d3` match intent (carried over).
- [x] Docs split 2026-11-10 (folder `docs/manual/` since the same evening): `01-manual.md` is now a short quick reference (owner's draft, language and facts corrected against the code); the old content moved unchanged to `02-reference.md`, `03-troubleshooting.md`, `04-incident.md`, `05-recovery.md` and `06-technologies.md` (headings promoted, cross-references fixed). Fixed on the way: `add-user` creates only the default profile (not default + none), dnsdist version no longer named. `update-docs` skill, KI README and conventions updated

**Blockers**: None

## [2026-11-09 21:44] [nxd] [main] KI sync: evidence script, SSH conf split, dnsdist apt source

**Objective & Rationale**: `/sync-kis` audit after `collect-evidence.sh` and the sshd drop-in split; KI specs must match code (`docs/ki/` > code > docs > work log).

**Implementation Plan Summary**: Update dns KI modules for drift found since last sync (`e50ef62`).

**Walkthrough Summary**:
- KI-DNS-05: documented `collect-evidence.sh` (Mac-side incident tool, not in manifest/links; output `/dev/shm/evidence-*.tgz` + sha256; secrets warning).
- KI-DNS-06: registration exception for `collect-evidence.sh` (root-only, unregistered by design).
- KI-DNS-03: SSH hardening row now cites both `00-hardening.conf` (`PermitRootLogin`) and `10-no-password.conf` (`PasswordAuthentication no`).
- KI-DNS-04: documented dnsdist 2.1 PowerDNS apt source, pin 600, unattended-upgrades allow-list; noted `update-check.sh` does not cover dnsdist.

**Current Status / TODOs**:
- [ ] Owner: verify KI edits match intent; server-side test of `collect-evidence.sh` still open (see entry below).

**Blockers**: None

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
- [ ] Internet outages almost daily (2026-11-02, -03, -04 17:55, -05 10:15–10:20, -06 09:50–10:25 and 12:25): WAN drops first, about 85 s later the mini's LAN link drops for 6 s (09:51:49, 12:26:48; modem's own reaction, kernel `enp9s0: Link is down`); longer LAN drops 10:22:59–10:25:06 and 11:07:29–11:11:12 were the owner restarting the modem, which brings the internet back; the 09:50 outage did not recover by itself in 35 min. Next: modem log / ISP with these times. Side note: `ata1: hard resetting link` 11:22:21 (one SATA reset on the mini; watch for more, then SMART)
- [ ] DPA template for business customers (account totals only by default): deferred by owner until the first business customer (base: EU standard contractual clauses 2021/915, GDPR Art. 28)
- [ ] Add future domains (`api`, `frontend`) when implemented
- [ ] VPS move: public page to the root `nxd.fi`, DNS stays on `dns.nxd.fi` (DoH, DoT `*.dns.nxd.fi`, profile downloads); download links on the page become absolute `https://dns.nxd.fi/p-...`; drop DynHost (static IP)
- [ ] VPS move, test setup: home mini stays as a test server, VPS becomes production. Flow: commit → `deploy` + `check` + tests on home → same commit `deploy` + `check` on VPS. Needs: per-host settings file outside the repo (domain e.g. a test subdomain vs `dns.nxd.fi`, DynHost only at home, IPs), hard-coded `dns.nxd.fi` in scripts moved to that file, own subdomain and cert for test, same Debian version on both. Test server has only test users and stays closed (not public, outside NIS2); family moves to the VPS
- [ ] VPS move, versioning: `main` = what the test server runs; a tested version is tagged (e.g. `v1.4`) and only tags go to the VPS; feature branches only for big changes (account app, payments); no release/hotfix branches (fix on `main`, test, tag); rollback = deploy the previous tag. `deploy <commit|tag>` already exists (`deploy.sh:17`); add: on production `deploy` accepts only a tag
- [ ] VPS move, home network: owner chose the whole home network to keep using the home (test) server via the modem's DHCP DNS (modem has no DoT; short test outages at home are acceptable). Devices with their own profile use whatever the profile points to
- [ ] VPS move, backups: test a full restore from backup as part of the move (backups have never been restored; also on the NIS2 list). Backups then go to cloud storage instead of (or besides) the USB disk at home, encrypted with age before upload (USB disk is in the same house as the server today)
- [ ] NIS2 / kyberturvallisuuslaki 124/2025: a public recursive resolver is a "DNS service provider" regardless of size (Traficom), natural persons included (NIS2 art. 6(38)); duties: Traficom operator register within 1 month, risk management, incident reports 24 h / 72 h / 1 month (significant = resolver fully down > 30 min, Reg. 2024/2690 art. 5). Service kept closed on purpose for this reason (page off, `nxd_public` profiles unused, only the owner's family on their own profiles). Before opening: owner asks Kyberturvallisuuskeskus whether a small private free service is in scope. Full list in `docs/legal-checklist.md`
- [ ] Status page (before opening; also helps NIS2 outage reporting): uptime and outage history for users. Must be monitored from outside the home server (a page on the same machine disappears with the outage), e.g. on the VPS or an external monitor. Idea: reuse `check` / `details` to write a small status file by cron (like `public-stats.sh` writes `stats.json`) that the outside monitor reads; only service-level results, no user data
- [ ] API phase: "test a domain" on the public page. Answer blocked/allowed per public profile + list name (like `why`), never the IP (would make the page an open resolver over HTTP). Needs strict input validation (no shell), rate limits, no logging, caching. Pi-hole v6 API search could be the base (not checked)
- [ ] API phase: "report a domain" form (scam sites and wrong blocks): spam protection, rate limits, review queue, never auto-block (false reports against legit sites), privacy text for reporter data. Until then reports by email (page has "Report a scam site" since 2026-11-09)
- [ ] Terms of use (before opening to others or charging; `docs/legal-checklist.md` section 5): own page linked from the public page and the order flow; paid customers accept actively (checkbox "I accept the terms and the privacy notice"), a "by using you accept" line alone is not enough and cannot weaken consumers' mandatory rights. Content: nature of the service (best-effort blocking, no guarantee), usage limits, forbidden use, liability limits, termination, disputes (Kuluttajariitalautakunta)

**Blockers**: None

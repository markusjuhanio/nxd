## [2026-11-13 10:56] [nxd] [main] pihole api password out of argv

**Objective & Rationale**: second pre-S0 bash task — the Pi-hole app password reached `jq` and `curl` argv in `why.sh` and `pihole-client.sh` (visible in `ps` to all users). Pass it to `jq` via env and the JSON body to `curl` via stdin instead.

**Implementation Plan Summary**:
- Plan: `.agents/plans/2026-11-13-pihole-password-argv.md` (`check-plan.sh` → plan ok, owner approved).
- Identical login block replaced in `dns/scripts/check/why.sh` and `dns/scripts/lib/pihole-client.sh`: `PW="$PW" jq -nc '{password: $ENV.PW}' | curl -d @-` — env for jq, stdin for curl; `jq` still does the JSON encoding.
- `docs/ki/dns/02-profiles-and-filtering.md:105` citation updated `:28-32`→`:29-33` (the `add` block shifted +1 line).

**Walkthrough Summary**: verify-changes: 0 high/med, 1 Low — `ts-core.md` still claimed the password-in-argv bug and had off-by-one line counts; fixed (:21 past tense, 2,571→2,573, `pihole-client.sh` 40→41, `why.sh` 73→74). Stub test reproduced: password absent from jq/curl argv, JSON on stdin, sid extraction works.

**Evidence**:
- Verified: `bash -n` clean on both scripts; local pipeline test — `{"password":"s3cret\"x"}` arrives on stdin while jq reads `$ENV.PW`; grep confirms no other `password:`/`PASSFILE`/`/auth` login blocks in `dns/scripts/`.
- Verified (owner, 2026-11-13): `deploy` → `18e915f`, `check` all OK, `why nxd_markus default doubleclick.net` — login works, `own deny rule` → `0.0.0.0`.

**Execution Rules**: None changed

**Current Status / TODOs**:
- [x] Plan approved, edits applied, `bash -n` clean, local pipeline test
- [x] Owner: `deploy` → `18e915f`, `file-check accept`, `check` all OK; `why nxd_markus default doubleclick.net` — identical correct output (own deny rule → `0.0.0.0`)
- [x] Committed and pushed (`18e915f`)

**Blockers**: None

**Files Modified**: dns/scripts/check/why.sh, dns/scripts/lib/pihole-client.sh, docs/ki/dns/02-profiles-and-filtering.md, docs/plans/ts-core.md, docs/work-log.md
**Plan**: .agents/plans/2026-11-13-pihole-password-argv.md
**Git Context**: main @ 18e915f keep pihole api password out of argv, pushed

**Verification Status**: Verified - No Issues
**Pushed**: Yes (18e915f)
**Deployed**: Yes (18e915f on mini)
**Status**: Done

## [2026-11-13 10:31] [nxd] [main] backup: add apt repo dirs to infra backup

**Objective & Rationale**: Q19 of the TS migration plan — backups must carry the apt repo config (`etc/apt/sources.list.d`, `etc/apt/preferences.d`, `etc/apt/keyrings`) so a restore can reinstall dnsdist (and later Node) without fetching keys by hand. Separate bash step before S0; the TS backup migration (S9) keeps the paths.

**Implementation Plan Summary**:
- Plan: `.agents/plans/2026-11-13-backup-apt-dirs.md` (`check-plan.sh` → plan ok, owner approved).
- `backup-infra.sh`: three dirs appended to the existing `for p in` list on the same physical line — no line shifts, `[ -e "/$p" ]` guard skips missing dirs; both `auto` (age) and manual (gpg) tar the same `files.tgz`, so one edit covers both.
- `restore-test.sh`: three `info_path` lines after the existing apt entry — INFO not FAIL, because pre-change backups legitimately lack the dirs and `manual/05-recovery.md` keeps the curl fallback.
- Docs: KI-04 §3 one line; `manual/05-recovery.md:65` dnsdist step now says the backup brings `etc/apt`, curl remains the fallback for old backups.

**Walkthrough Summary**: verify-changes: 1 Low — KI-04 insert shifted lines, stale `04-operations-and-deploy.md` citations in `restore-test.sh` (:122→:124 ×3, :135-136→:137-138 ×3, :117→:119); fixed, targets re-read.

**Evidence**:
- Verified: `bash -n` clean on both scripts; all cited line numbers read this session (`backup-infra.sh:25`, `restore-test.sh:114`, `manifest:31-32`, `dnsdist-21.list:1`, `05-recovery.md:65`).
- Verified (owner, 2026-11-13): three dirs exist on mini (`ls -ld` → `drwxr-xr-x`); `deploy` → `2c256ef`; `sudo backup-infra`; `restore-test` on the Mac: 24 passed / 0 failed, three `INFO … present` for the apt dirs.

**Execution Rules**: None changed

**Current Status / TODOs**:
- [x] Plan approved, edits applied, `bash -n` clean
- [x] Owner verified on mini: dirs exist, `deploy` → `2c256ef`, `backup-infra`, `restore-test` PASS (24/0, apt dirs `present`)
- [x] Committed and pushed (`2c256ef`)

**Blockers**: None

**Files Modified**: dns/scripts/system/backup-infra.sh, dns/scripts/system/restore-test.sh, docs/ki/dns/04-operations-and-deploy.md, docs/manual/05-recovery.md, docs/work-log.md
**Plan**: .agents/plans/2026-11-13-backup-apt-dirs.md
**Git Context**: main @ 2c256ef add apt repo dirs to infra backup, pushed

**Verification Status**: Verified - No Issues
**Pushed**: Yes (2c256ef)
**Deployed**: Yes (2c256ef on mini)
**Status**: Done

## [2026-11-13 10:05] [nxd] [main] Plan: dns/ in TypeScript with shared core

**Objective & Rationale**: Owner wants all dns/ code in TypeScript run by Node (no bash left), with a shared core ready before the API and web clients; Node required on server and Mac.

**Implementation Plan Summary**:
- Plan: `docs/plans/ts-core.md` (roadmap like `api-v1.md`): inventory of all 64 shell files with TS targets, core layout, Node install/pin (server, Mac, fresh machine, restore), deploy/backup/restore without bash, execFile-only rule, tests (`node --test`, `tsc --noEmit`), 21 owner questions.
- Migration S0–S12: one commit + one `deploy` per step on `main`; bash originals stay on the server until S12 for rollback; each step is its own Planned task.

**Walkthrough Summary**:
- Read every script, `deploy.sh`, manifest, links, cron, systemd units; Node facts from nodejs.org (2026-11-13).
- Found, not fixed: deploy never deletes removed files or stale links (`deploy.sh:76,120-123`); backup lacks apt sources/prefs/keyrings (`backup-infra.sh:23-31`); Pi-hole API password in `jq` argv (`why.sh:33`, `pihole-client.sh:15`); `check`/`details`/`live`/`public-page` not in `dns/links`; KI 05:81 says collect-evidence is never deployed, but `dns/manifest:2` deploys it.
- reviewer: 6 rounds, all findings applied (update-caddy step, S1 split into apt-only S1a + checks S1b, S4 split per job, core modules land with their first command).

**Evidence**:
- Verified: script inventory and line citations — files read this session; 64 files / 2,573 lines — `ls`, `wc -l`; Node 26/24/22 LTS, type stripping stable since v24.12.0 — nodejs.org fetch; `node:sqlite` 1.2 release candidate — `sqlite.json`.
- Unverified: server bindings of check/details/live/public-page — `ssh mini 'type check details live public-page'`; Debian nodejs version — `apt-cache policy nodejs`; NODE_OPTIONS dropped by sudo — `sudo sudo -V`; NodeSource repo details, Node EOL dates, `node --check`/`--test` on `.ts` — plan "Unsure" list.

**Execution Rules**: Each migration step is a separate Planned task (own `.agents/plans/` file, `check-plan.sh`, `verify-changes`, owner-approved commit, one `deploy`); no step starts before its questions are answered.

**Current Status / TODOs**:
- [x] Plan written and reviewed (`docs/plans/ts-core.md`)
- [ ] Owner: run the 3 read-only checks on mini (bindings, `apt-cache policy nodejs`, `sudo -V`)
- [x] Owner answered Q1–Q21: all recommendations; Q6 → fnm + `.node-version` on the Mac, Q19 → apt dirs into backup before S0
- [x] Commit the plan (`2279094`, pushed)
- [x] Pre-S0 bash task: apt dirs into the backup list (Q19) — `2c256ef`, owner-verified (restore-test 24/0, dirs `present`)
- [x] Pre-S0 bash task: Pi-hole API password out of argv — `18e915f`, owner-verified (deploy + `why` OK)
- [ ] Next: S0 (Mac only) as its own Planned task — both pre-S0 bash tasks done

**Blockers**: Owner checks on mini

**Files Modified**: docs/plans/ts-core.md, docs/work-log.md
**Plan**: docs/plans/ts-core.md
**Git Context**: main @ 18e915f keep pihole api password out of argv, pushed

**Verification Status**: N/A
**Pushed**: Yes (18e915f)
**Deployed**: Not needed
**Status**: In progress

## [2026-11-12 13:34] [nxd] [main] check warns when manual backup is stale

**Objective & Rationale**: `check` warned `backup` only for the nightly USB backup; the manual `sudo backup-infra` copy left no trace. Owner wants a warning when the manual backup is over 14 days old or was never recorded.

**Implementation Plan Summary**:
- Plan: `.agents/plans/2026-11-12-manual-backup-check.md` — status-file pattern copied from `backup.status`: `backup-infra.sh` writes `TS=` to `/var/lib/admin-audit/manual-backup.status` in the manual gpg branch only (the `auto` path used by `backup-disk` does not, so nightly runs can't mask a stale manual backup).
- `check-all.sh`: `manual-backup` warning (>14 d or missing) + `Manual` UPKEEP row; `check-details.sh`: `manual <age>d ago` in UPKEEP. Docs: KI 04/05, conventions checklist coupling line, owner manual 02/03/05 (Finnish).

**Walkthrough Summary**:
- Stub test of the extracted status-parsing block (temp dir): missing → `none` + warn; 3 d/10 d → no warn; 20 d/40 d → `LATE` + warn. `details` block: missing → `manual none`, 5 d/30 d → `manual Nd ago`.
- verify-changes: 0 findings; reviewer pass then found a day-flooring edge (warning fired only at 15 d) → threshold now compares seconds (`>14*86400`, boundary re-tested: 14 d exactly no warn, 14 d+1 h warn) and a singular/plural doc slip → fixed; third finding was owner-dictated wording, kept. Re-verify: 0 findings.

**Evidence**:
- Verified: script logic and warning thresholds — stub runs + `bash -n` clean on all three scripts (shellcheck not installed on this Mac); verify-changes reproduction, `verification-findings.md` (0 issues).
- Unverified: `details` UPKEEP line on the server (shows same status file; code path identical to `check`).

**Execution Rules**: None changed

**Current Status / TODOs**:
- [x] Owner: on `mini` ran `deploy` (cd70b04) → `file-check accept` → `check`: `manual-backup` warning + `Manual · none` before backup, `Manual · 0d ago` and `network OK` after `sudo backup-infra`.

**Blockers**: None

**Files Modified**: dns/scripts/system/backup-infra.sh, dns/scripts/check/check-all.sh, dns/scripts/check/check-details.sh, docs/ki/conventions.md, docs/ki/dns/04-operations-and-deploy.md, docs/ki/dns/05-monitoring-and-cli.md, docs/manual/02-reference.md, docs/manual/03-troubleshooting.md, docs/manual/05-recovery.md, docs/work-log.md
**Plan**: .agents/plans/2026-11-12-manual-backup-check.md
**Git Context**: cd70b04 add manual backup staleness check

**Verification Status**: Verified - No Issues
**Pushed**: Yes (cd70b04)
**Deployed**: Yes (cd70b04 on mini)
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

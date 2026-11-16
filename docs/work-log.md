## [2026-11-16 20:09] [nxd] [main] TS core S10 collect-evidence migration: implemented + verified, awaiting commit

**Objective & Rationale**: S10 of the ts-core migration (`docs/plans/ts-core.md`): port `collect-evidence.sh` to standalone `collect-evidence.mts` — the Mac-side incident tool whose `/tmp` copy must run without the untrusted server repo, so `node:` builtins only, no `core/` imports. Plan: `.agents/plans/2026-11-16-s10-collect-evidence.md` (plan-review 2 rounds; owner approved with "approved").

**Implementation Plan Summary**:
- One new standalone `.mts` (no project imports): root guard, `umask 077`, `/dev/shm` workspace, 33 state files in bash order, the three `bash -c` loops as builtins (`/proc` exe readlinks, per-user crontabs, authorized_keys), tar copy loops, `MANIFEST.sha256`, `.tgz`+`.sha256`, `chown ${SUDO_USER:-root}`/`chmod 600`, signal cleanup (129/130/143) + `finally`.
- `.mts` coverage added: `tsconfig.json` include `dns/**/*.mts`, `eslint.config.js` files glob `**/*.mts` (`*.ts` globs do not match `.mts`).

**Walkthrough Summary**:
- Wrote the port, fixed lint (dead optional checks on the non-null stdio tuple types, object key order); local checks green; non-root guard verified.
- Change review #1: 3 findings — EPIPE crash in `pipeTar` (missing stream `'error'` handlers → `uncaughtException` skipped `finally`), `mkdirSync` outside `try` (temp-dir leak), `ts-core.md` `node --check` `.mts` wording overstated; #2: EPIPE fix incomplete (`tar cf` blocked on a readerless pipe → hang); #3: no findings after `unpack.on('close') → pack.stdout.destroy()`.

**Evidence**:
- Verified: `check-plan.sh` → `plan ok`; plan-review reports `.agents/reports/plan-review-s10-collect-evidence{,-r2}.md`.
- Verified: `npx tsc --noEmit`, `npx eslint .`, `npx prettier --check .` clean; `node --test tests/` 305/305; `.mts` confirmed in the tsc program; exec bit 0755; verifier reproduced the `pipeTar` EPIPE/hang fixes in `/tmp` replicas (rounds 2–3).
- Verified: non-root run → stderr `run as root: sudo node /Users/markus/nxd/dns/scripts/system/collect-evidence.mts`, exit 1.
- Verified (owner on mini 2026-11-16 20:18–20:25): `deploy` → `deployed 4758f10`, `file-check accept` 401 entries, `check` all OK; Mac `scp` → `ssh -t mini 'sudo node /tmp/collect-evidence.mts'` → six log lines + `done: /dev/shm/evidence-mini-20261116-201922.tgz (184M)`, exit 0; `shasum -a 256 -c` on Mac → `OK`; `tar tzf` structure → exactly `state/`, `files/`, `MANIFEST.sha256`; `state/date.txt` headers `# date -Is` + ISO timestamp; server cleanup exit 0. Owner note: rsync must use the `evidence-*` glob — naming only the `.tgz` skips the `.sha256`.
- Unverified: none — full package run completed on mini.

**Execution Rules**: `.mts` stays standalone — `node:` builtins only, never `core/`/`dns/`; `.sh` stays deployed until S12; the Mac copy is the one run (no `links`/`commands` entry); server steps are owner-run, one action per message.

**Current Status / TODOs**:
- [x] Read S10 sources + runtime/docs context; write plan; `check-plan.sh` ok
- [x] Plan review 2 rounds → clean (r2 no findings)
- [x] Owner approved ("approved")
- [x] Implement S10 (`collect-evidence.mts`, tsconfig/eslint `.mts`, KI-05/06 + conventions + ts-core Facts, owner manuals 01/04)
- [x] Local checks + verify-changes (3 rounds → no findings)
- [x] Commit + push `4758f10`
- [x] Owner post-push tests per plan "Test it yourself" — all 7 steps passed (deploy/file-check/check, scp, evidence run 184M, sha256 OK, package structure, date.txt headers, cleanup)

**Blockers**: None — awaiting commit decision

**Files Modified**: `dns/scripts/system/collect-evidence.mts` (new), `tsconfig.json`, `eslint.config.js`, `docs/ki/{conventions.md,dns/05-monitoring-and-cli.md,dns/06-conventions.md}`, `docs/manual/{01-manual.md,04-incident.md}`, `docs/plans/ts-core.md`
**Plan**: `.agents/plans/2026-11-16-s10-collect-evidence.md`
**Git Context**: `4758f10` migrate collect-evidence to typescript (s10) — pushed, deployed on mini

**Verification Status**: Verified - No Issues
**Pushed**: Yes (4758f10)
**Deployed**: Yes (4758f10)
**Status**: Done

## [2026-11-16 17:52] [nxd] [main] TS core S9 backup migration: implemented + verified, awaiting commit

**Objective & Rationale**: S9 of the ts-core migration (`docs/plans/ts-core.md`): port `backup-infra.sh` (manual gpg / `auto` age), `backup-disk.sh` (mount, run, prune, `backup.status`) and Mac-side `restore-test.sh` to TypeScript; `backup-disk.service` ExecStart and `dns/links` repoint in the same commit. Plan: `.agents/plans/2026-11-16-s9-backup-restore.md` (plan-review 3 rounds; owner approved with "execute the plan").

**Implementation Plan Summary**:
- Three entries (`backup-infra.ts`, `backup-disk.ts`, `restore-test.ts`) + new `core/runtime/signals.ts` (bash `trap … EXIT` parity: SIGINT/SIGTERM/SIGHUP → cleanup + exit 128+n); `bin.ts` +14 programs, `context.ts` +4 backup paths; archive layout, file names, status-file formats and PASS/FAIL/INFO output unchanged; `.sh` stay deployed until S12.
- `backup-disk.ts` spawns `backup-infra.ts auto` as a child process like the bash did; `restore-test.ts` resolves gpg/age/tar/unzip via PATH (Mac Homebrew prefixes — deliberate exception to the `bin.ts` absolute-path rule, documented in plan Limits).

**Walkthrough Summary**:
- Read all S9 bash sources, runtime modules (`exec/cli/elevate/context/fsx/bin`), `status.ts`, `links`, `manifest`, `backup-disk.{service,timer}`, KI-04/05/06, conventions, core/01, owner `05-recovery.md`; verified bash `trap EXIT` runs on SIGTERM (exit 143) locally → signal-handler design.
- Verified external-program paths against Debian trixie package file lists (`mount`/`umount` in the `mount` package at `/usr/bin/*`, `mountpoint` `/usr/bin`, `ufw`/`unbound` `/usr/sbin`).
- Plan review #1: 2 medium (wrong machine labels + missing `~/nxd` cwd for `fnm exec` in "Test it yourself") → section rewritten to 7 steps; #2: 1 low (stale "steps 1–6" in success criteria) → fixed; #3: no findings.
- Implemented all three entries + `signals.ts`; hit and fixed: bare `node --test` discovers `restore-test.ts` via its `*-test.ts` glob → documented `node --test tests/` (conventions.md:56, KI-CORE-01); unbound `-V` needed stderr unfiltered past `head` (group `2>&1` parity); consumer citations re-resolved twice as line numbers shifted.
- Change review #1: 3 findings (umount `allowFail` swallowed the bash EXIT-trap status replacement; stale `dns/manifest:33/34` cites; missing `4f2724a:` pins in S9 test cites); #2: 2 low (`fnm exec` needs `~/nxd` cwd — owner doc now says `hakemistossa ~/nxd`; context.ts provenance cite extended to `:42-43`); #3: 1 low (stale `context.ts:` cites in decisions doc → `:50-110`,`:70`); #4: no findings.

**Evidence**:
- Verified: `check-plan.sh` → `plan ok`; plan-review reports `.agents/reports/plan-review-s9-backup-restore{,-r2,-r3}.md` (round-1 reviewer checked every bash line cite and exec.ts API claim against the repo).
- Verified (owner on mini): `command -v` → `/usr/bin/{age,apt-mark,crontab,dpkg,gpg,mount,mountpoint,nmcli,rsync,tar,umount,uname}`; `ls -l` → `/usr/sbin/{ufw,unbound}` exist — all 14 new `bin.ts` paths confirmed.
- Verified: `npx tsc --noEmit`, `npx eslint .`, `npx prettier --check .` clean; `node --test tests/` 305/305; `node --check` all new `.ts`; exec bits 0755 on the three entries; verifier re-ran the same checks in a temp copy (round #4 no findings).
- Verified (owner 2026-11-16 18:04–18:15): `deploy` → `repo/deployed: 013ee56`, `file-check accept` 400 entries, `check` ALL OK; `sudo backup-infra` → `backup: /home/markus/infra-backup-2026-11-16.tgz.gpg` (2 219 331 B, owner markus, `manual-backup.status` TS fresh); `sudo backup-disk` → `backup: /mnt/backup/infra/infra-backup-2026-11-16.tgz.age` + df line + `backup.status` TS/SIZE/COUNT/FREE fresh, `findmnt` empty after; Mac `restore-test.ts` → `result: 24 passed, 0 failed` on both the `.gpg` and a copied `.age` (`--key`).
- Unverified: `|| true` state commands whose binary is missing reject on spawn error where bash continued (allowFail covers exit codes only; all binaries owner-verified present on mini).

**Execution Rules**: bash files stay deployed until S12; secrets only via stdin/fetch bodies; server/Mac steps are owner-run, one action per message; restore-test consumer citations must be updated to real `.ts` line numbers in the same commit.

**Current Status / TODOs**:
- [x] Read S9 sources + runtime/docs context; write plan; `check-plan.sh` ok
- [x] Plan review 3 rounds → clean (r3 no findings)
- [x] Owner verified 14 program paths on mini
- [x] Owner approved ("execute the plan")
- [x] Implement S9 per plan (3 entries, signals.ts, bin/context, links, service unit, tests, KI/owner docs)
- [x] Local checks + verify-changes review (4 rounds → no findings)
- [x] Commit + push `013ee56`
- [x] Owner post-push: `deploy`+`file-check accept`+`check`, `sudo backup-infra` (gpg+status), Mac `restore-test` `.gpg`+`.age` (24/0 both), `sudo backup-disk` (age+status+unmount)
- [x] Next-night `check` after the 03:30 timer — owner waived the wait at finalize ("lets fix it after if something fails"); if `backup` warns, it becomes a new task

**Blockers**: None — awaiting commit decision

**Files Modified**: `core/runtime/{bin,context,signals}.ts`, `dns/scripts/system/{backup-infra,backup-disk,restore-test}.ts`, `dns/links`, `dns/systemd/backup-disk.service`, `tests/{helpers.ts,core/runtime/signals.test.ts,dns/scripts/entry.test.ts}`, `docs/ki/{conventions.md,core/01-shared-core.md,dns/04-operations-and-deploy.md,dns/06-conventions.md}`, `docs/manual/05-recovery.md`, `docs/plans/decisions/2026-11-16-dns-folder-layout.md`
**Plan**: `.agents/plans/2026-11-16-s9-backup-restore.md`
**Git Context**: `013ee56` migrate backup scripts to typescript (s9) — pushed, in sync with origin

**Verification Status**: Verified - No Issues
**Pushed**: Yes (013ee56)
**Deployed**: Yes (013ee56 — owner `deploy` output `repo/deployed: 013ee56`)
**Status**: Done

## [2026-11-13 21:30] [nxd] [main] agent-setup: keep review output out of chat

**Objective & Rationale**: Owner-approved fix: the main agent still pasted the reviewer's/verifier's report output into chat before HANDOFF. Added the rule to `skills/reviewer/SKILL.md` step 5 and `skills/verify-changes/SKILL.md` (the "link the owner to its report" bullet): chat gets only HANDOFF's one-line Review and the link.

**Implementation Plan Summary**:
- Direct mode (docs/*.md only). The sentence inserted verbatim at the two named spots; in verify-changes the run-on sentence was split around it.

**Walkthrough Summary**:
- reviewer step 5: rule sits between the LINKS clause and "Do not argue with a finding".
- verify-changes "Run it independently" bullet: rule sits right after the report-link sentence; "run the `save-progress` skill" continues as the next sentence.
- Review (reviewer skill, 1 round, independent subagent): no issues found.

**Evidence**:
- Verified: sentence added character-for-character at both spots — file read + `git diff` this session; commit `2c26514` — `git log`/`git status` output; review report `.agents/reports/review-2026-11-13-no-chat-review-output.md`.
- Unverified: the rule's effect on future sessions — applies from the next session that reads the skills.

**Execution Rules**: unchanged.

**Current Status / TODOs**:
- [x] Edits + review + commit `2c26514` (agent-setup, owner-approved message)
- [ ] Push agent-setup `2c26514` on owner OK
- [ ] Work-log commit (nxd) on owner OK

**Blockers**: None

**Files Modified**: agent-setup — `skills/reviewer/SKILL.md`, `skills/verify-changes/SKILL.md`; nxd — `docs/work-log.md`
**Plan**: None
**Git Context**: agent-setup `2c26514` keep review output out of chat; handoff gets review line + link (main, ahead 1, not pushed); nxd work-log pending commit

**Verification Status**: Verified - reviewer skill, 1 round, no issues
**Pushed**: No (agent-setup `2c26514` ahead of origin; nxd clean)
**Deployed**: Not needed
**Status**: In progress

## [2026-11-13 13:20] [nxd] [main] S0: TS core skeleton (Mac)

**Objective & Rationale**: S0 of the dns/ TypeScript migration (docs/plans/ts-core.md): Mac-only repo setup + shared core skeleton — Node 26 type stripping, core/pure ports, core/exec.ts, tests. No dns/ or server changes, no deploy.

**Implementation Plan Summary**:
- Plan: `plans/2026-11-13-s0-ts-core.md` (check-plan.sh → plan ok; owner approved with 3 exec.ts additions: no hidden output cap, clean process.env, basename+-c guard — later hardened per owner to any-shell argv[0] + `allowShell`).
- exec.ts API contract committed to `docs/plans/ts-core.md` → exec.ts API (durable spec every later step copies).

**Walkthrough Summary**:
- Repo setup: `.node-version` (26), `package.json` (type module, engines 26.x, devDeps typescript+@types/node only), `package-lock.json`, `tsconfig.json` (strict, nodenext, noEmit).
- `core/pure`: validate.ts, model.ts, format.ts — bash ports with `<commit>:path:line` citations; `core/exec.ts` (run/pipe/stream + ExecError), `core/node.ts` (NODE_MAJOR=26).
- `tests/`: 41 node:test cases, fake Runner injection, no real programs.
- Docs: new `docs/ki/core/` domain, conventions.md, ki/README.md, api-v1.md (api-ctl.ts), ts-core.md facts + exec.ts API section, `docs/manual/06-technologies.md` Finnish `core/` section.
- Owner mid-task additions: shell guard hardened (any shell argv[0] of 9 lowercased basenames rejected unless `allowShell: true` — pre-S11 `deploy.sh` rollback only); Finnish wording fixes in owner docs.

**Evidence**:
- Verified: `npx tsc --noEmit` clean; `node --test` 41/41 (owner re-ran and pasted output); `node --check` all core `.ts`; `.ts`/`.mts`/symlink+shebang execution; `npm ci` devDeps only, 0 vulns; fnm node v26.13.1.
- Verified (verifiers, temp copies): same checks + live real-spawn guard tests (9 shells, `allowShell`, `env` wrap); 60 commit-pinned citations spot-checked via `git show`.
- Found: `/usr/bin/node` absent on the Mac (fnm) → entry shebang is `#!/usr/bin/env node` (ts-core.md).
- Unverified: the 3 mini checks (bindings, `apt-cache policy nodejs`, `sudo -V`) — owner items feeding S1a+.

**Execution Rules**: unchanged — each migration step is its own Planned task.

**Current Status / TODOs**:
- [x] S0 implemented; local checks green; 4 verify-changes rounds (last: no issues)
- [x] Owner: reviewed diff, approved commit `57dbce9`, pushed; re-ran `node --test` → 41/41
- [ ] Next: S1a (Node on server via NodeSource apt) as its own Planned task — needs the 3 mini checks

**Blockers**: None for S0 (done); S1a needs the mini checks

**Files Modified**: .node-version, package.json, package-lock.json, tsconfig.json, core/{exec,node}.ts, core/pure/{validate,model,format}.ts, tests/core/**, docs/ki/core/{README,01-shared-core}.md, docs/ki/{README,conventions}.md, docs/plans/{api-v1,ts-core}.md, docs/manual/06-technologies.md
**Plan**: plans/2026-11-13-s0-ts-core.md
**Git Context**: main @ 57dbce9 add ts core skeleton, pushed

**Verification Status**: Verified - No Issues
**Pushed**: Yes (57dbce9)
**Deployed**: Not needed
**Status**: In progress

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

**Execution Rules**: Each migration step is a separate Planned task (own `plans/` file, `check-plan.sh`, `verify-changes`, owner-approved commit, one `deploy`); no step starts before its questions are answered.

**Current Status / TODOs**:
- [x] Plan written and reviewed (`docs/plans/ts-core.md`)
- [ ] Owner: run the 3 read-only checks on mini (bindings, `apt-cache policy nodejs`, `sudo -V`)
- [x] Owner answered Q1–Q21: all recommendations; Q6 → fnm + `.node-version` on the Mac, Q19 → apt dirs into backup before S0
- [x] Commit the plan (`2279094`, pushed)
- [x] Pre-S0 bash task: apt dirs into the backup list (Q19) — `2c256ef`, owner-verified (restore-test 24/0, dirs `present`)
- [x] Pre-S0 bash task: Pi-hole API password out of argv — `18e915f`, owner-verified (deploy + `why` OK)
- [x] S0 (Mac only): TS core skeleton — `57dbce9`, pushed, owner-verified (`node --test` 41/41)
- [ ] Next: S1a (Node on server via NodeSource apt) as its own Planned task — needs the 3 mini checks above

**Blockers**: Owner checks on mini

**Files Modified**: docs/plans/ts-core.md, docs/work-log.md
**Plan**: docs/plans/ts-core.md
**Git Context**: main @ 18e915f keep pihole api password out of argv, pushed

**Verification Status**: N/A
**Pushed**: Yes (18e915f)
**Deployed**: Not needed
**Status**: In progress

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

**Blockers**: None

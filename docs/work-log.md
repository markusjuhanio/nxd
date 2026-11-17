## [2026-11-17 20:15] [nxd] [main] KI sync: ts-core migration + KI domain rename dns→server

**Objective & Rationale**: `/sync-kis` audit of the whole ts-core migration (`docs/plans/ts-core.md`, S0–S14): KI specs must match code (`docs/ki/` > code > docs > work log). Scope: all commits since last KI sync `8f9b0d3` (2026-11-11) — the `dns/*.sh`→TypeScript rewrite, `dns/`→`server/` rename, `dns/scripts/`→`commands/` move. Two read-only exploration subagents (one per domain) + own reads of every cited line. Owner then approved renaming the KI domain `docs/ki/dns/` → `docs/ki/server/` (code folder is `server/`).

**Implementation Plan Summary**: fix only lines the code contradicts (`RULE:`/`INVARIANT:`/`LIMIT:` preserved); port citations `// <file>.sh:N` and `/opt/nxd/dns/` server paths stay verbatim; KI domain rename = `git mv` + `KI-DNS-*`→`KI-SERVER-*` + `domain: dns`→`domain: server` + live `docs/ki/dns/` refs repointed.

**Walkthrough Summary**:
- KI-CORE-01: `needsRoot` count → 3 (`commands`, `restore-test`, `save-admin-log`); deploy `node --check` scope + `NODE_MAJOR` wording; `bin.ts` S8/S11 additions; missing exports `validDomain`/`fmtF`/`ECS_USER_BASE`/`secondary`.
- KI-SERVER-01: per-IP rate limit default 100→50 when unset (`dnsdist.conf:93`); KI-02/03 `NAME_VALIDATION` claims → actual validator set (`validAccountId`, `validUserName`, `validUserId`, `validName`) + `del-user` short-name resolution; KI-04 engines→`NODE_MAJOR`; KI-05 dropped `trigger`, added `reset-logs`/`check-ports`/`log-space`/`debug-user` nxd_public/`add-profile [account]` arg; KI-06 `needsRoot` exception list.
- conventions.md: manifest coverage gained `commands/`; "dns script messages"→"Command messages"; domain mapping `server/`+`commands/` → `docs/ki/server/`.
- Action Guards added to `core/README.md` (6) + `server/README.md` (4: blocklist/font licenses, evidence-package handling, never-edit `deploy.sh`).
- Rename: `git mv docs/ki/dns docs/ki/server`; all ids/domain fields/titles/refs updated in docs/ki/ + docs/plans/; `ki/dns` survives only in work-log history and git-ignored `.agents/` plans.

**Evidence**:
- Verified: every finding's KI line re-read beside the source line before edit; `.sh`/`.inc`/comment sweep (628 refs) all commit-pinned provenance or verbatim literals (`check-all.sh` ps-regex, `test-dot.sh` backup entry); `grep` confirms zero live `KI-DNS`/`docs/ki/dns`/`domain: dns` outside history.
- Verified: `git diff` contains only intended KI/plans edits; no secrets.
- Reviews: #1 → no findings (pre-rename edits); #2 → no findings (rename delta); gate marked after each.

**Current Status / TODOs**:
- [x] Audited `8f9b0d3`..`c5c61dd`; KIs synced to current code
- [x] KI domain rename `dns`→`server` complete + reviewed
- [x] Owner approves commit message → commit `c726e10` (pushed), finalize `9cac239` (pushed)
- [ ] Owner docs synced (`update-docs`): 5 lines in `docs/manual/{01,02}` — commit pending

**Blockers**: None

**Files Modified**: `docs/ki/**` (11 files + `dns/`→`server/` rename), `docs/plans/{b2b-readiness,pre-vps-backlog,ts-core}.md`, `docs/plans/decisions/2026-11-16-dns-folder-layout.md`, `docs/manual/{01-manual,02-reference}.md` (owner docs, uncommitted)
**Plan**: —
**Git Context**: `c726e10` sync kis to ts-core migration and rename ki domain dns→server; base `c5c61dd`

**Verification Status**: Verified - No Issues
**Pushed**: Yes (c726e10)
**Deployed**: N/A (docs only)

## [2026-11-17 14:02] [nxd] [main] TS core S14 layout rename: dns/→server/, commands/

**Objective & Rationale**: S14 of the ts-core migration (`docs/plans/ts-core.md:286`), the last step, implementing owner decision `docs/plans/decisions/2026-11-16-dns-folder-layout.md` (option 3): `git mv dns server`; the 51 command files move out to top-level `commands/` deployed to `/opt/nxd/commands/`; `/opt/nxd/dns/` stays for configs and data. Plan: `.agents/plans/2026-11-17-s14-layout-rename.md` (owner-approved; plan review 3 rounds, r3 no findings — `.agents/reports/plan-review-s14-layout-rename-r3.md`).

**Implementation Plan Summary**:
- `git mv dns server`; `dns/scripts/{check,system,users}` → `commands/{checks,system,users}` (`check` → `checks` to match `core/checks/`, owner call mid-task); `public-page.template.html` → `server/public/`; tests mirror under `tests/{core,commands,server}`.
- `server/deploy.ts` repo paths updated + re-exec trio `server/deploy.ts` → `dns/deploy.ts` → `dns/deploy.sh` (rollback across the rename); manifest gains `commands/` dir row + template row, drops `dns/scripts/`; links/cron/systemd repoint to `/opt/nxd/commands/`; `fileCheckPaths` gains `/opt/nxd/commands`.
- Orphaned `/opt/nxd/dns/scripts/` removed by one owner `rm -rf` — no new manifest feature for a one-time need.

**Walkthrough Summary**:
- 101 renames via `git mv` (exec bits kept); 50 wrappers' imports shrunk `../../../core/` → `../../core/`; docs sweep split live paths (→ `server/`/`commands/`) from historical/provenance refs (kept `dns/`).
- Review #1 → 8 findings (1 medium: plan "Test it yourself" lists missing apt-file rows + wrong core-file count; 6 low docs/couplings; 1 style) — all fixed; #2 → 1 low (plan still said `check/`) — fixed; #3 → no findings.
- Mid-work fixes: backtick typo in deploy.ts:487, delegation test import depth, exec-bit test root URL, prettier/eslint ordering.

**Evidence**:
- Verified: `tsc --noEmit`, `eslint .`, `prettier --check .` clean; `node --test tests/` 351/351 (temp-copy rerun by verifier); `node --check` clean on `server/deploy.ts`, `commands/checks/check-all.ts`, `commands/system/collect-evidence.mts`; exec bits 100755 on all entry files; deploy.ts diff vs `HEAD:dns/deploy.ts` shows only intended changes; re-exec trio + manifest/links/cron/systemd targets confirmed by deploy tests (S14 priority, pre-S14 fallback, pre-S11 sh fallback, every links target deployed).
- Verified (owner output, mini @ `37acb31`): fetch+merge ff → `37acb31`; `sudo node /opt/nxd/repo/server/deploy.ts` → `files that differ:` = the expected 9 rows (`commands/`, `core/`, `server/deploy.ts`, 2 systemd units, `server/cron/nxd`, `server/public/public-page.template.html`, `server/apt/52unattended-dnsdist`, `server/apt/53unattended-nodejs`), no removals; `apt-get install -y nodejs` fired as expected (already newest); 42 `link:` repoints; `deployed 37acb31`; `deploy status` → `repo: 37acb31 · deployed: 37acb31` in sync.
- Verified (owner output, mini @ `37acb31`): `commands` → full list via repointed `/usr/local/bin/commands` → `/opt/nxd/commands/system/commands.ts`; `sudo file-check` → 103 changes = 51 added `/opt/nxd/commands/**` files + `/opt/nxd/dns/public/public-page.template.html`, 42 changed `/usr/local/bin` links + `/opt/nxd/dns/deploy.ts` + 2 systemd units + the 6 edited `/opt/nxd/core/**` files — the exact expected set, nothing else.
- Verified (owner output, mini @ `37acb31`): `rm -rf /opt/nxd/dns/scripts` clean; `file-check accept` → `baseline saved: 336 entries`; `check` → all OK end to end (the repointed link runs `/opt/nxd/commands/checks/check-all.ts`); `grep -c '/opt/nxd/commands' /etc/cron.d/nxd` → 8, `/etc/systemd/system/save-admin-log.service` → 2.

**Execution Rules**: command names/output byte-identical; `/opt/nxd/dns/` server paths unchanged; historical `dns/` refs (provenance, rollback strings, plan/log history) stay verbatim.

**Current Status / TODOs**:
- [x] Implementation + tests + docs complete; local checks green
- [x] Change reviews #1–#3 → no findings; review gate marked
- [x] Commit + push `37acb31`
- [x] Owner deploy steps 1–4 on mini: fetch, merge, `sudo node /opt/nxd/repo/server/deploy.ts` → `deployed 37acb31`, `deploy status` in sync (owner output)
- [x] Owner step 5 `commands` (full list) + step 6 `file-check` (103 = exact expected set) (owner output)
- [x] Owner steps 7–9: `rm -rf /opt/nxd/dns/scripts`, `file-check accept` (336), `check` all OK (owner output)
- [x] Owner step 10: cron/systemd `/opt/nxd/commands` greps → 8 and 2 (owner output)

**Blockers**: None

**Files Modified**: 139 staged entries — `dns/`→`server/` renames, `dns/scripts/`→`commands/{checks,system,users}`, `tests/dns/`→`tests/{server,commands}`; edited: `server/{deploy.ts,manifest,links,cron/nxd,systemd/*}`, `core/runtime/{cli,bin,config,context}.ts`, `core/pure/validate.ts`, `core/system/restore-test.ts`, `tsconfig.json`, `.gitignore`, `.prettierignore`, `tests/**`, `docs/ki/**`, `docs/manual/*`, `docs/plans/*`
**Plan**: `.agents/plans/2026-11-17-s14-layout-rename.md`
**Git Context**: `37acb31` rename dns/ to server/, move commands to top level (s14) — pushed; base `f162768`

**Verification Status**: Verified - No Issues
**Pushed**: Yes (37acb31)
**Deployed**: Yes (37acb31)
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
- [x] B2B readiness roadmap (MSP sales, pilot plan, MSP features, legal/commercial sequencing, outreach draft) → `docs/plans/b2b-readiness.md` (2026-11-17)

**Blockers**: None

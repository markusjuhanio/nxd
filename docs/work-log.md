## [2026-11-14 11:21] [nxd] [main] ts-core S1a: Node 26 via NodeSource apt

**Objective & Rationale**: Step S1a of `docs/plans/ts-core.md` — put Node.js 26 on `mini` through a repo-managed NodeSource APT setup so later steps can run TypeScript; `deploy` gains a generic `apt-install:<pkg>` post-action.

**Implementation Plan Summary**:
- 4 new `dns/apt/` files (nodejs.list `node_26.x`/`nodistro`, nodesource-pub.asc, nodejs.pref origin-pin 600, 53unattended-nodejs `site=`/`component=`), 4 manifest rows, one `deploy.sh` case arm; docs: KI-04, conventions, core KI, ts-core plan, Finnish manual.

**Walkthrough Summary**:
- Live-checked NodeSource repo before writing: `dists/nodistro/InRelease` exists (`Origin/Label . nodistro`, `Components: main`), Packages = nodejs+nsolid only (latest 26.13.1-1nodesource1); key fingerprint `6F71…E0B4` and InRelease signature verified in a temp GNUPGHOME.
- verify-changes, 4 rounds: r1 6 low (stale restore-test.sh citations, core-KI pin list, ts-core facts, 3 Finnish) — all fixed; r2 1 medium + 1 low (failed apt-install never retried → documented manual recovery + rerun hint; "6 places"→5) — fixed; r3 1 low (message named only install, not update) — fixed; r4 0 findings.
- shellcheck not installed on the Mac (earlier "exit 1" was command-not-found); `bash -n`, prettier, `tsc` pass.

**Evidence**:
- Verified: `bash -n` deploy.sh + restore-test.sh; prettier check; `tsc --noEmit`; gpg fingerprint/signature; live NodeSource Release/Packages fetches; review report `.agents/reports/verification-findings.md` (0 findings, round 4).
- Unverified: `apt-cache policy nodejs` on mini (Debian candidate), actual install, `node --version`, unattended-upgrades run — owner steps pending.

**Execution Rules**: commit only after owner approval; server checks one at a time via HANDOFF; Node major pin lives in package.json engines, .node-version, core/node.ts, dns/apt/nodejs.list — change together.

**Current Status / TODOs**:
- [x] dns/apt files + manifest + deploy.sh action + all docs
- [x] Local checks + verify-changes (4 rounds, clean) + reviewer (owner wording fixes, 1 round clean)
- [x] Commit + push `105bbc4` add nodesource apt for node 26 and deploy apt-install (owner-approved)
- [ ] Owner on mini: `deploy` → `node --version` → `apt-cache policy nodejs` → key fingerprint → `file-check accept` + `check`

**Blockers**: None (server verification pending owner)

**Files Modified**: dns/deploy.sh, dns/manifest, dns/scripts/system/restore-test.sh, dns/apt/{nodejs.list,nodejs.pref,nodesource-pub.asc,53unattended-nodejs}, docs/ki/{conventions.md,core/01-shared-core.md,dns/04-operations-and-deploy.md}, docs/manual/{01-manual,02-reference,05-recovery,06-technologies}.md, docs/plans/ts-core.md
**Plan**: `.agents/plans/2026-11-14-s1a-node-apt.md`
**Git Context**: `105bbc4` add nodesource apt for node 26 and deploy apt-install (main, pushed)

**Verification Status**: Verified - No Issues (verify-changes 4 rounds + reviewer 1 round, all clean)
**Pushed**: Yes (`105bbc4`)
**Deployed**: No
**Status**: In progress

## [2026-11-14 08:38] [nxd] [main] agent-setup: HANDOFF and PLAN-CHAT paragraph format

**Objective & Rationale**: Owner-approved fix: chat template formatting — Status is its own paragraph, all labels between Status and the question form one paragraph with markdown hard breaks (two trailing spaces), the question its own paragraph.

**Implementation Plan Summary**:
- Direct mode (docs only, `workflow.md`). Both templates: blank line after Status (added to PLAN-CHAT), two trailing spaces on every label line, formatting sentence added to both rules' prose.

**Walkthrough Summary**:
- reviewer skill, 1 round, independent subagent: 0 findings.

**Evidence**:
- Verified: diff read back this session; trailing spaces confirmed via `grep -n ' $' workflow.md` (11 label lines); review report `~/agent-setup/projects/agent-setup/reports/review-chat-paragraph-format.md`.
- Unverified: rendering in chat — applies from the next session that reads the file.

**Execution Rules**: commit messages via `create-commit-msg` skill; commit only after owner approval

**Current Status / TODOs**:
- [x] Edit + review (0 findings)
- [x] Commit + push agent-setup `b7cb30a` format handoff and plan-chat labels as one paragraph (owner-approved)
- [x] Work-log commit (nxd) — this commit

**Blockers**: None

**Files Modified**: agent-setup — `workflow.md`; nxd — `docs/work-log.md`
**Plan**: None
**Git Context**: agent-setup `b7cb30a` format handoff and plan-chat labels as one paragraph (main, pushed); nxd `main` — work-log entry in this commit

**Verification Status**: Verified - No Issues (reviewer skill, 1 round)
**Pushed**: Yes (agent-setup `b7cb30a`; nxd with this commit)
**Deployed**: Not needed
**Status**: In progress

## [2026-11-14 08:30] [nxd] [main] agent-setup: PLAN-CHAT template for planned mode

**Objective & Rationale**: Owner-approved fix: planned-mode chat output was too long (resume state and verification notes printed in chat). Added a fixed PLAN-CHAT template in workflow.md, moved resume state into the plan file, and replaced the resume-task skill's chat-dump step.

**Implementation Plan Summary**:
- Direct mode (docs + one shell comment). workflow.md: new PLAN-CHAT rule after HANDOFF; Planned mode → "in chat: PLAN-CHAT only"; plan file gains a conditional "resume state" section (objective, done before, pending, unverified, blockers, verification notes).
- resume-task SKILL.md step 4 "Present Resume Context" chat block → resume state goes into the plan file; Direct-mode and question paths get no structured block.
- SETUP.md test 5 + check-plan.sh comment updated to "Approve the plan? y/n".

**Walkthrough Summary**:
- verify-changes round 1: 3 low — fixed Mode-line scope in the PLAN-CHAT spec and the Direct-mode path in resume-task; check-plan.sh not validating the conditional section accepted as a known limit.
- verify-changes round 2: 0 findings.

**Evidence**:
- Verified: diffs read back via `git -C ~/agent-setup diff` this session; round-2 report `~/agent-setup/projects/agent-setup/reports/verification-findings.md` (0 findings); repo-wide grep — no `Proceed? y/n` left in plan-approval context (AGENTS.md HALT options unrelated).
- Unverified: the template's effect on future sessions — applies from the next session that reads the files.

**Execution Rules**: commit messages via `create-commit-msg` skill; commit only after owner approval

**Current Status / TODOs**:
- [x] Edits + verify-changes (2 rounds, round 2 clean)
- [x] Commit + push agent-setup `92393e4` add plan-chat template for planned mode (owner-approved)
- [x] Work-log commit (nxd) — this commit

**Blockers**: None

**Files Modified**: agent-setup — `workflow.md`, `skills/resume-task/SKILL.md`, `agent-template/SETUP.md`, `scripts/check-plan.sh`; nxd — `docs/work-log.md`
**Plan**: None
**Git Context**: agent-setup `92393e4` add plan-chat template for planned mode (main, pushed); nxd `main` — work-log entry in this commit

**Verification Status**: Verified - No Issues
**Pushed**: Yes (agent-setup `92393e4`; nxd with this commit)
**Deployed**: Not needed
**Status**: In progress

## [2026-11-13 22:51] [nxd] [main] agent-setup: commit messages come from create-commit-msg skill

**Objective & Rationale**: Owner-approved fix: proposed commit messages must always come from the `create-commit-msg` skill (workflow.md COMMIT/HANDOFF), and the skill must enforce a single-idea subject — one short lowercase imperative line, no semicolons, `+` or comma-joined clauses; two ideas → name the main one or propose two commits.

**Implementation Plan Summary**:
- Direct mode (docs/*.md only). workflow.md: COMMIT rule names the skill as the message source; HANDOFF's "proposed commit messages" item points at it.
- create-commit-msg SKILL.md step 2: subject line rewritten with the new constraints; step 3 allows one output line per proposed commit (review fix).

**Walkthrough Summary**:
- Review (reviewer skill, 2 rounds, independent subagents): r1 1 low — step 3's singular "line" conflicted with the new two-commit case → fixed ("one per proposed commit"); r2 no issues.
- Path-removal change (`09dc281`) was already committed and pushed → this fix is its own commit.

**Evidence**:
- Verified: edits read back via `git -C ~/agent-setup diff` this session; review report `.agents/reports/review-2026-11-13-commit-msg-rule.md`; `09dc281` committed and pushed — `git status -sb`, `git show --stat`.
- Unverified: the rule's effect on future sessions — applies from the next session that reads the files.

**Execution Rules**: unchanged.

**Current Status / TODOs**:
- [x] Edits + review (2 rounds) done
- [x] Commit agent-setup `b9d84fa` require create-commit-msg skill for commit messages (owner-approved)
- [x] Push agent-setup `b9d84fa` (main, in sync with origin)
- [x] Work-log commits nxd `dd15f53` log commit message skill rule + `b18a539` archive finished work-log entries (owner-approved, pushed); 3 done entries archived to `docs/work-log-archive/2026-11.md`

**Blockers**: None

**Files Modified**: agent-setup — `workflow.md`, `skills/create-commit-msg/SKILL.md`; nxd — `docs/work-log.md`, `docs/work-log-archive/2026-11.md`
**Plan**: None
**Git Context**: agent-setup `b9d84fa` require create-commit-msg skill for commit messages (main, pushed); nxd `dd15f53` + `b18a539` (main, pushed)

**Verification Status**: Verified - reviewer skill, 2 rounds, round 2 no issues
**Pushed**: Yes (agent-setup `b9d84fa`; nxd `dd15f53`+`b18a539`)
**Deployed**: Not needed
**Status**: In progress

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

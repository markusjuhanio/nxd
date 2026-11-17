## [2026-11-17 09:01] [nxd] [main] TS core S12 remove bash: implemented, verified, owner tests pending

**Objective & Rationale**: S12 of the ts-core migration (`docs/plans/ts-core.md`), the final step: delete every remaining `dns/**/*.sh`/`*.inc` (64 files incl. `deploy.sh`), drop the `.sh`/`.inc` compat links and `bash -n` validation so `main` has no bash under `dns/`. Plan: `.agents/plans/2026-11-17-s12-remove-bash.md`.

**Implementation Plan Summary**:
- Deletions only for the 64 files; `dns/links` 77→43 rows (whole `/usr/local/sbin` compat block + `update-caddy.sh` gone); `dns/cron/nxd` 3 jobs call the `.ts` paths directly; `deploy.ts` loses the `bash -n` loop, `bin.bash` and the `allowShell` need; 18 usage/message strings in 17 files → bare command names; tests, KI, ts-core.md, owner docs (Finnish) synced; `~/agent-setup` scan-infra SKILL.md updated separately.

**Walkthrough Summary**:
- All 64 `.sh`/`.inc` deleted; `dns/scripts/lib/` gone; links/cron/deploy.ts/runtime cleaned; stale comments and citations fixed (`restore-test.ts` → current TS paths, provenance `.sh:line` cites kept).
- One test fix during verification: `entry.test.ts` teleporter citation `04-operations-and-deploy.md:140`→`:136` after the KI-04 `related_files` row removal shifted lines −4.
- Change reviews: #1 → 2 low (KI-DNS-06 index row still said "Bash script style"; `valid_name`→`validName` in KI-02/03), both fixed; #2 → no findings.

**Evidence**:
- Verified: `fd -e sh -e inc . dns/` empty; `git ls-files '*.sh' '*.inc'` empty; `dns/links` 43 rows no `.sh`/`.inc`/sbin; `dns/cron/nxd` no `/usr/local/sbin`; `dns/scripts/lib/` absent; `dns/deploy.ts` index mode 100755.
- Verified: `npx tsc --noEmit`, `npx eslint .`, `npx prettier --check .` clean; `node --test tests/` 345/345; verifier re-ran all in a temp copy (345/345).
- Unverified: real `deploy` removal listing, stale-link cleanup, cron `.ts` paths, owner alias breakage — server-only, covered by plan "Test it yourself" steps 1–7 on mini.

**Execution Rules**: pre-S11 commits keep their own `deploy.sh` — `deploy <commit>` rollback still runs it from that checkout; never describe `deploy.sh` as current. Server steps are owner-run, one action per message.

**Current Status / TODOs**:
- [x] All deletions, links/cron/deploy/runtime/test/doc updates implemented
- [x] Local checks green; change reviews #1–#2 (r2 no findings); `review-gate.sh --mark` pending this entry
- [ ] Owner tests on mini per plan steps 1–7 (alias cleanup → deploy → status → file-check/check → add-user usage → rollback probe)
- [ ] Commit + push after owner approval; work-log finalize
- [ ] `~/agent-setup` scan-infra SKILL.md commit (separate repo)

**Blockers**: None

**Files Modified**: 64 deletions under `dns/` (`deploy.sh`, `dns/scripts/**/*.{sh,inc}`); `dns/{deploy.ts,links,cron/nxd}`; `core/runtime/{bin,exec}.ts`; `dns/scripts/{system,users}/*.ts` (comments/usage); `tests/{core/runtime/exec.test.ts,dns/deploy.test.ts,dns/scripts/{entry,exec-bit}.test.ts}`; `.prettierignore`; `docs/ki/**` (8 files); `docs/manual/{01,02,03,06}*.md`; `docs/plans/{ts-core,pre-vps-backlog}.md`; `docs/work-log.md`
**Plan**: `.agents/plans/2026-11-17-s12-remove-bash.md`
**Git Context**: uncommitted on `main` (parent `ed8b461`)

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-11-17 06:54] [nxd] [main] TS core S11 deploy.ts migration: done

**Objective & Rationale**: S11 of the ts-core migration (`docs/plans/ts-core.md`): port `deploy.sh` to `dns/deploy.ts` and repoint the `deploy` link at a manifest-deployed copy (`/opt/nxd/dns/deploy.ts`) so the entry point survives every checkout state. Owner-decided additions on top of the port: dir manifest entries mirror the repo (`--delete`, removed files backed up to `prev`), stale `/opt/nxd/` symlinks removed, `--itemize-changes` detection closes the mode-only blind spot (pre-vps-backlog item 7), `apt-install:<pkg>` action. Plan: `.agents/plans/2026-11-16-s11-deploy-ts.md`.

**Implementation Plan Summary**:
- One new `dns/deploy.ts` (self-contained, imports only `core/runtime/*`): status/dry-run/apply/`<commit>` modes, fetch+ff/checkout, `NXD_DEPLOY_REEXEC` re-exec of the checked-out engine (`deploy.ts` via node child, `deploy.sh` direct exec for pre-S11 rollbacks), manifest/links scan, `files that differ:` + `will be removed:` pre-prompt lists, `node --check`/`bash -n`/`visudo`/lists/settings pre-flight, prev snapshot + rsync/install copy, linter gate with `prev` restore, actions, links create + stale removal, `last`+log+`deployed`.
- `dns/links:77` → `/opt/nxd/dns/deploy.ts`; new `dns/manifest:8` file row; `core/runtime/context.ts` +5 paths, `bin.ts` +7 programs; `tests/dns/deploy.test.ts` fixture + cases citing `4ab37d6:dns/deploy.sh`.

**Walkthrough Summary**:
- Resumed mid-review: implementation + plan + owner/KI docs were already in the tree; change reviews #1–#2 had run (findings fixed: manifest-deployed link target for the dangling-link scenario, `links:77` citation, golden citations, scan-argv assertion, rsync scan `stderr`, stat `allowFail`, chdir diagnostic).
- Review #3: 2 findings — `confirm` → `confirmPartial` (`deploy.sh` has no `set -e`, so an unterminated `y` confirms) plus regression test; `02-reference.md` `prev`-backup claim rescoped to files. #4: no findings.

**Evidence**:
- Verified: `npx tsc --noEmit`, `npx eslint .`, `npx prettier --check .` clean; `node --test tests/` 346/346; `node --check dns/deploy.ts` OK; `check-plan.sh` → `plan ok`; `dns/deploy.ts` exec bit 0755 (git index 100755); review reports `.agents/reports/verify-s11-r{1..4}-findings.md` (r4 no findings), diffs `verify-s11-r{1..4}.diff`.
- Verified: `deploy.sh` frozen untouched (`git diff HEAD` names only the listed files); `deploy.sh:5` = `set -uo pipefail` (no `-e`) read this session — `confirmPartial` parity.
- Verified (owner on mini 2026-11-17, steps 1–5 all passed): `deploy` bash→`deployed b145739` + `link:` repoint; second `deploy` TS→`files that differ: core/` + `will be removed:` stale `/opt/nxd/core/` files → `deployed b145739`; `deploy status` in sync. chmod 644 probe → `dns/scripts/` diff → restored 755. Stale probe link → `will be removed:` + `remove link:` → ENOENT. `file-check accept` 385 entries, `check` all OK. `deploy b85494b` bash rollback `deployed b85494b` → `deploy` `b145739` → in sync (`file-check accept` + `check` re-run OK).
- Unverified: none — full deploy cycle incl. rollback ran on mini.

**Execution Rules**: `deploy.sh` stays frozen as the pre-S11 rollback engine until S12 — never edit it; every removal is listed before `(y/n)`; server steps are owner-run, one action per message.

**Current Status / TODOs**:
- [x] S11 implemented (`dns/deploy.ts`, links/manifest, context/bin additions, tests, KI + owner docs)
- [x] Local checks green; change reviews #1–#4 (r4 no findings); `review-gate.sh --mark` recorded
- [x] Commit + push `b145739`
- [x] Owner post-push tests per plan "Test it yourself" steps 1–5 (all `after push` on mini) — all passed

**Blockers**: None

**Files Modified**: `dns/deploy.ts` (new), `dns/links`, `dns/manifest`, `core/runtime/{bin,context,exec}.ts`, `tests/dns/deploy.test.ts` (new), `tests/{helpers.ts,dns/scripts/{entry,exec-bit}.test.ts,core/runtime/exec.test.ts}`, `dns/scripts/system/restore-test.ts`, `docs/ki/{conventions.md,core/01-shared-core.md,dns/{README.md,04-operations-and-deploy.md,05-monitoring-and-cli.md,06-conventions.md}}`, `docs/manual/{01-manual.md,02-reference.md,05-recovery.md,06-technologies.md}`, `docs/plans/{pre-vps-backlog.md,ts-core.md}`, `docs/work-log.md`
**Plan**: `.agents/plans/2026-11-16-s11-deploy-ts.md`
**Git Context**: `b145739` migrate deploy to typescript (s11) — pushed

**Verification Status**: Verified - No Issues
**Pushed**: Yes (b145739)
**Deployed**: Yes (b145739)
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

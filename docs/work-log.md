## [2026-11-16 15:04] [nxd] [main] TS core S8 monitoring commands: implemented and verified on mini

**Objective & Rationale**: S8 of the ts-core migration (`docs/plans/ts-core.md`): port the monitoring/diagnostic commands `why`, `check` (`check-all.sh`), `details` (`check-details.sh`) and `live` (`live.sh` + `live-sec.inc`) to TypeScript, shared logic into `core/checks/`, and add the four `/usr/local/bin` links. Plan: `.agents/plans/2026-11-16-s8-monitoring-commands.md` (plan-review 3 rounds; owner-approved).

**Implementation Plan Summary**:
- Four entries (`why.ts`, `check-all.ts`, `check-details.ts`, `live.ts`) + six `core/checks/` modules (probes, machine, gravity, iptag, ports, status); `check-ports.ts` reuses `droppedPorts`; byte-identical output except two documented deviations: `check` refreshes `/var/lib/nxd-updates/status` on read when inputs are newer, and the DoT probe uses `node:tls` instead of `openssl s_client`.
- Self-elevation via `runEntry` where bash used the `sudo check-all.sh` alias; `PiFetch`/`UpdateFetch` injectable; secrets stay out of argv/env (Pi-hole password in the POST body only).

**Walkthrough Summary**:
- Parity work against the bash sources line-by-line: awk `NF`/numeric coercion, `head -n1` literal-first-line, `jq` truthiness, `stat %Y` flooring, `printf` truncation/half-to-even (`fmtF`), Node `comm` → script basename, field-anchored `SRC=` scanning, `index($0," ")` FILE text, DoT `!~` counting incl. interior empties.
- New tests: `tests/core/checks/{gravity,iptag,machine,ports,probes,status}.test.ts` + S8 sections in `entry.test.ts` — 282 tests total (was 245).
- Docs: `conventions.md` couplings (iptag, updates writer↔reader, files.log writer↔reader, fileCheck paths↔manifest), KI-05 rows (`check`→`check-all.ts`, `why`→`why.ts`, updates refresh), KI-06 stale example fixed, `core/01-shared-core.md` six new module rows + api/users additions, `ts-core.md` binding facts, owner docs (3 Finnish edits: update-check schedule row, scripts/lib dormant note, ip-tag→iptag.ts).
- Change review: 6 rounds. Fixed: fileCheck throw aborting check/details (→ degrade like no-`set -e` bash: mkdir/snapshot/now-write failures continue, `/dev/null`'d finds stay silent, awk can't-open → `Files · OK`), corrupt multi-line `TS=` (`arithWord` emulates bash `$(( ))` operand parsing → `ts: null` → elif path), comment misstatement. Round 6: no findings. Report: `.agents/reports/verification-findings.md`.

**Evidence**:
- Verified: `npx tsc --noEmit`, `npx eslint .`, `npx prettier --check .` clean; `node --test` 282/282; `node --check` on the new entries; external program paths confirmed on mini by owner (`/usr/bin/{clear,df,du,free,ps,sensors,ss,top,wg}`, `/usr/sbin/smartctl`).
- Verified (reviewer): two full diff passes vs `why.sh`/`check-all.sh`/`check-details.sh`/`live.sh`/`live-sec.inc`/`check-extra*.inc`/`file-check.sh` incl. temp-copy reproductions of the degraded paths.
- Unverified: none remaining for S8 — mini's awk dialect on a directory operand (`files.now` as dir; BWK-empty vs gawk-fatal) only matters under manual sabotage; code follows the BWK branch.

**Execution Rules**: bash files stay deployed until S12; secrets only via stdin/fetch bodies; run tests only in a temp copy (reviewer rule).

**Current Status / TODOs**:
- [x] Implement S8 per plan (entries, core/checks, links, comments)
- [x] Tests + local checks + docs (KIs, conventions, ts-core, owner docs)
- [x] Change review 6 rounds → clean; review gate marked
- [x] Owner on mini: `deploy` da2bb76 → 1332e99 → 557a19a; `file-check accept` (396 entries); `check`/`details` vs bash — diffs only in dynamic rows (counts, memory, temp, load, scanner paths); `why` identical output allow+deny states; `live 5` streams; `type` → `check`/`details` sudo aliases (still shadow, resolve via sbin links), `live`/`public-page` real bin files; `TS=1` stale → refresh → `Updates · none`
- [x] Deploy bug found + fixed: `dns/scripts/` dir sync misses mode-only diffs (rsync dry-run) → S8 entries deployed 644 → `chmod +x` on mini + exec-bit test + backlog item 7

**Blockers**: None

**Files Modified**: `core/checks/{files,gravity,iptag,machine,ports,probes,status}.ts`, `core/{pihole/api,pure/format,pure/validate,runtime/bin,runtime/context,users/users}.ts`, `dns/{links,scripts/check/{check-all,check-details,check-ports,why}.ts,scripts/system/{file-check,live}.ts}`, `tests/{helpers,dns/scripts/{entry,exec-bit}.test,core/checks/*}.ts`, `docs/ki/{conventions,core/01-shared-core,dns/05-monitoring-and-cli,dns/06-conventions}.md`, `docs/manual/{02-reference,03-troubleshooting}.md`, `docs/plans/{ts-core,pre-vps-backlog}.md`, `docs/work-log.md` — 37 paths
**Plan**: `.agents/plans/2026-11-16-s8-monitoring-commands.md`
**Git Context**: `da2bb76` migrate monitoring commands to typescript (s8); `1332e99` executable bit on s8 entry points; `c1fcce4` test exec bit on dns/scripts entry points; `557a19a` log deploy mode-detection gap in pre-vps backlog (all pushed, deployed 557a19a)

**Verification Status**: Verified - No Issues
**Pushed**: Yes (557a19a)
**Deployed**: Yes (557a19a)
**Status**: Done

## [2026-11-16 11:58] [nxd] [main] TS core regroup S7b: implemented

**Objective & Rationale**: Owner asked whether `core/` is logically structured before the remaining ts-core migration steps; review found logic grouped by file kind, not topic (dnsdist's Lua readers in `data/`, restart in `dnsdist.ts`, stats in `checks/`+top level; profile code split across `data/users.ts`, `profile.ts`, and entry-point bodies). Decided to regroup `core/` into Angular-style feature folders as a new step S7b before S8. Plan: `.agents/plans/2026-11-16-s7b-core-regroup.md` (plan-review 2 rounds; owner-approved).

**Implementation Plan Summary**:
- Whole-file `git mv` moves only: runtime (bin/cli/config/context/elevate/exec/fsx/node), dnsdist (dnsdist+limits+debug+safesearch+ratelimit+stats), pihole unchanged, accounts, users, profiles (`profile.ts` → `profiles/mobileconfig.ts`), pure/checks unchanged; `core/data/` disappears.
- Imports and path comments only in code; tests mirror the new layout under `tests/core/` (tests are not deployed, so no test files next to source); a few bundled test files split per module.
- Not in scope: logic inside command entry points, `dns/scripts/` folders, `tests/dns/scripts/entry.test.ts` split — later steps.

**Walkthrough Summary**:
- Plan review #1: 4 findings fixed (isMainModule test relative-path body edit, missed doc citations, test-path grep, test-title uniqueness check); review #2: 3 low fixed.
- Owner decision recorded: old copies of moved files stay in `/opt/nxd/core/` (deploy never deletes, `deploy.sh:85`) and are removed at the S11 TS deploy; roadmap S7b row added to `docs/plans/ts-core.md` (`9f43948`, pushed).
- Change review on the roadmap row: 1 low citation fixed, round 2 clean.
- Implemented: 16 `git mv` source moves + 8 test moves/5 splits; import codemod over 43 entry points (283 specifiers); eslint import-sort reordered + moved file-header comments inside a few import blocks; `isMainModule` relative path fixed for deeper dir.
- Change review #1: 1 low (`ts-core.md` script tables kept `data/*` shorthand → renamed to new folders, verified against each entry's real imports) + 1 style (`own-domains.ts` header comment below an import → moved back); review #2: no findings.

**Evidence**:
- Verified: `check-plan.sh` → `plan ok`; plan reviews and change review reports in `.agents/reports/`; `9f43948` pushed.
- Verified (owner): import check `imports ok: 43` on the current tree at HEAD before the move (session command output).
- Verified post-move: `tsc --noEmit`, `eslint .`, `prettier --check .` clean; `node --test` 245/245 (baseline 245, titles unique); `node --check` all `.ts`; local import smoke `imports ok: 43`; `git status` 97 files, only this task's; staged diff = renames + import/comment lines only; old-path grep hits only history/plan Q&A.
- Verified (owner on mini): `deploy` → `deployed 0b59498`; `deploy status` → `repo: 0b59498 · deployed: 0b59498` in sync; import check → `imports ok: 43`; `sudo file-check accept` → `baseline saved: 384 entries` (was 367); `check` → all OK, `Files · OK`.

**Execution Rules**: move files with `git mv`; only import lines and path comments change; test titles must stay identical and unique; stale server copies are removed at S11, not by hand.

**Current Status / TODOs**:
- [x] Structure review, plan written, plan-review 2 rounds, owner approval
- [x] S7b row + S11 stale-copy decision in `docs/plans/ts-core.md` — committed `9f43948`, pushed
- [x] Implement S7b per `.agents/plans/2026-11-16-s7b-core-regroup.md` (moves, imports, docs, local checks, change review clean)
- [x] Commit + push (`0b59498`)
- [x] Owner: deploy + 5 guided server steps — deploy, status in sync, `imports ok: 43`, baseline 384, `check` OK

**Blockers**: None

**Files Modified**: 97 files — 16 core moves into `runtime/ dnsdist/ accounts/ users/ profiles/`; import/comment edits in all core files + 43 `dns/scripts/**.ts` + `tests/`; test layout mirrors source (`tests/core/<topic>/`); docs: `ts-core.md`, `pre-vps-backlog.md`, `ki/{conventions,README,core/README,core/01-shared-core,dns/05,dns/06}.md`, `manual/06-technologies.md`, `work-log.md`
**Plan**: `.agents/plans/2026-11-16-s7b-core-regroup.md`
**Git Context**: `9f43948` add s7b core regroup row to migration plan (pushed); `0b59498` regroup core into topic folders (s7b) (pushed)

**Verification Status**: Verified - No Issues
**Pushed**: Yes (0b59498)
**Deployed**: Yes (0b59498)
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

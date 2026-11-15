## [2026-11-15 18:50] [nxd] [main] TS migration S5: simple writers

**Objective & Rationale**: Port the seven simple writer commands — `rate-limit`, `set-quota`, `set-stats`, `debug-user`, `add-account`, `public-page`, `build-public-page` — to TypeScript per `docs/plans/ts-core.md` S5, preserving outputs, file formats, owners, modes and operational behavior; `.sh` files stay deployed until S12. Plan: `.agents/plans/2026-11-15-s5-simple-writers.md` (plan-review 4 rounds; owner-approved).

**Implementation Plan Summary**:
- New core: `pure/validate.bashTestInt` (decimal `[ ]` semantics, int64 bound), `data/limits.{renderLimitsLua,applyLimit}` + `dnsdist.checkDnsdistConfig` (shared limits.lua write path), `data/debug.{debugEntries,renderDebugLua}`, `data/users.setStatsFlag`, `data/accounts.{setQuotaLimits,appendAccountRow}`, `stats.statsDrop`, `fsx.atomicRewrite` (sed `-i` parity), `context.{dnsdistConf,publicBuiltDir,publicFontsDir,publicPageTemplate}`, `bin.dnsdist`.
- `dns/links`: 6 `/usr/local/bin` + 4 `/usr/local/sbin` repoints to `.ts`; `/usr/local/sbin/rate-limit.sh` stays `.sh` (still called by add-user/del-user/del-account and show-* helpers until S6/S7/S12).

**Walkthrough Summary**:
- Plan review caught octal-vs-decimal `[ ]` semantics (`08`→8, `010`→10 via `bashTestInt`; `$(( ))` stays octal in debug-user minutes) and a wrong sbin link list.
- Entry review found and fixed: `parseLimitsLua` empty-key read-resplit parity, `getAll` closing-quote relaxation, missing `related_files` entries.
- One test expectation corrected: single-target `rate-limit` read has no ` qps` suffix (rate-limit.sh:28).

**Evidence**:
- Verified: `tsc --noEmit`, `eslint .`, `prettier --check .`, `node --test` 194/194, `node --check` on all 7 entries — all clean this session; entry modes 100755.
- Verified: change review #2 (independent subagent, delta) — no findings; round 1 had 3 low (all fixed).
- Unverified: runtime behavior on mini — pending deploy + owner test sequence (rate-limit round trip, add/set-quota account, del-account via still-bash sbin link, set-stats/debug-user, public-page build/publish/unpublish).

**Execution Rules**: unchanged — `.sh` files remain until S12; remaining bash callers keep using `/usr/local/sbin/*.sh` links.

**Current Status / TODOs**:
- [x] Implementation + core additions + links + tests + KI docs
- [x] Local checks + change review #2 clean
- [ ] Owner: approve commit → push
- [ ] Deploy on mini + owner runtime verification (plan's test sequence)

**Blockers**: None

**Files Modified**: core/{bin,context,dnsdist,fsx,stats}.ts, core/data/{accounts,debug,limits,users}.ts, core/pure/validate.ts, dns/links, dns/scripts/{check/debug-user,system/build-public-page,system/public-page,users/add-account,users/rate-limit,users/set-quota,users/set-stats}.ts (new), tests/{helpers.ts,core/data/misc.test.ts,core/pure/validate.test.ts,core/stats-checks.test.ts,dns/scripts/entry.test.ts}, docs/ki/{core/01-shared-core.md,core/README.md,dns/02-profiles-and-filtering.md,dns/05-monitoring-and-cli.md}
**Plan**: `.agents/plans/2026-11-15-s5-simple-writers.md`
**Git Context**: uncommitted on `main`

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-11-15 15:56] [nxd] [main] TS migration S4e: update-caddy

**Objective & Rationale**: Port `dns/scripts/system/update-caddy.sh` to TypeScript per `docs/plans/ts-core.md` S4e — rebuild Caddy via xcaddy (ovh + layer4 plugins) and swap the binary safely, preserving outputs, flags, module checks, `--build-only`, env-file merge for `caddy validate`, the `caddy.prev` restore path and exit-code parity. Plan: `.agents/plans/2026-11-15-s4e-update-caddy.md` (plan-review 2 rounds, 2 findings fixed; owner-approved).

**Implementation Plan Summary**:
- New `update-caddy.ts` entry (`runEntry({main, needsRoot: true})`); `mkdtemp` workdir + `rmSync` finally replaces `mktemp -d` + trap; masked `version`/`is-active` probes use try/catch → `''`/false (the update-check.ts pattern — `allowFail` alone doesn't cover spawn errors).
- `core/bin.ts` +`cp` (`/usr/bin/cp`), +`xcaddy` (`/home/markus/go/bin/xcaddy`); `core/context.ts` +`caddyOvhEnv`, +`caddyfile`; `dns/links` both entries → `.ts` (`.sh` stays deployed until S12).
- Env merge: `parseEnvFile(readIfExists(...))` over `config.env` + `/etc/caddy/ovh.env`, passed per-invocation via `env` — no `bash -c`, no `process.env` mutation; `GOMAXPROCS=2` + PATH augmentation scoped to the xcaddy child only.

**Walkthrough Summary**:
- Plan review #1 caught `allowFail`-only masking (spawn failures would escape) and an incomplete `parseEnvFile` consumer list → both fixed; round 2 clean.
- Owner `command -v` gates on mini confirmed `xcaddy`/`go` under the script's PATH dirs and `/etc/caddy/ovh.env` key names (values never exposed).
- Test-side: helpers gained a `'*'` argv[0] fallback (the mkdtemp-built binary path is unpredictable) + `caddyOvhEnv` fixture; 9 entry tests cover build-only, full swap order/env, module guards, build/validate failures, inactive→restore, masked probes, missing env files. ESLint `no-unnecessary-condition` quirk on `options.env?.` chains resolved via the exec.test.ts `as Record<string,string>` cast precedent.

**Evidence**:
- Verified: `tsc --noEmit`, `eslint .`, `prettier --check .`, `node --test` 166/166, `node --check` — all clean this session; entry mode 100755.
- Verified: change review #1 (independent subagent) — no findings; report `.agents/reports/verification-findings.md`.
- Verified (owner on mini): `deploy` → `deployed 8aa111a`, links retargeted; `sudo /usr/local/bin/update-caddy --build-only` → xcaddy build ok, `new version: v2.11.9 h1:…`, `build ok, not installed`; `file-check accept` baseline 346; `check` all OK.

**Execution Rules**: unchanged — each migration step is its own Planned task; the real binary swap runs only when a Caddy update is due.

**Current Status / TODOs**:
- [x] Implementation + local checks + change review
- [x] Owner: approve commit → `8aa111a` + push
- [x] Deploy on mini — `8aa111a` deployed, `--build-only` clean, `check` all OK (owner)

**Blockers**: None

**Files Modified**: dns/scripts/system/update-caddy.ts (new), core/bin.ts, core/context.ts, core/config.ts, dns/links, tests/helpers.ts, tests/dns/scripts/entry.test.ts, docs/ki/{core/01-shared-core.md,core/README.md,dns/01-architecture-and-flow.md,dns/04-operations-and-deploy.md}
**Plan**: `.agents/plans/2026-11-15-s4e-update-caddy.md`
**Git Context**: `8aa111a` migrate update-caddy to typescript (pushed)

**Verification Status**: Verified - No Issues
**Pushed**: Yes (8aa111a)
**Deployed**: Yes (8aa111a)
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

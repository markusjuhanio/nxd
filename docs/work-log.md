## [2026-11-14] [nxd] [main] journald volatile journal + admin-audit archiver fix

**Objective & Rationale**: Fix the journald ordering break on mini (all files share seqnum_id `7d7c24…` while entry seqnums restart per boot → old-boot entries sort last) which wedged `save-admin-log`'s cursor at the Nov-5 tail — `auth.log` recorded nothing since ~Nov 5 and `MaxRetentionSec=1day` was unenforced. Owner decision: option A, volatile journal (RAM-only `/run/log/journal`, current boot). Plan: `.agents/plans/2026-11-14-journald-ordering-fix.md` (owner-approved, 3 revision rounds).

**Implementation Plan Summary**:
- New tracked drop-in `dns/system/journald-size.conf` → `/etc/systemd/journald.conf.d/size.conf` via manifest (`restart:systemd-journald`): `Storage=volatile`, `RuntimeMaxUse=30M`, `SystemMaxUse=30M` (fallback), `MaxRetentionSec=1day`, `ForwardToSyslog=yes`. The file existed server-side only before; it is tracked now.
- `save-admin-log.ts`: cursor removed → `--since <admin-log.status TS − 1 h>` window (first run = full journal scan), each batch stable-sorted by short-iso timestamp, exact-line dedup vs `auth.log`, `-- No entries --` never appended, `admin-log.status` written only on journalctl exit 0.
- `check-all.sh`: `Admin log` row in SECURITY + `admin-log` warning when status missing or >2 h (second-precision, `manual-backup` pattern).
- Tests: 4 save-admin-log cases (full scan, sort+dedup, --since window + status advance, failure keeps status).
- Docs: KI 04/05/conventions; Finnish manuals 02-reference (4 lines), 03-troubleshooting (new warning row), 06-technologies.

**Walkthrough Summary**:
- Recovery is the archiver's first post-deploy run (no status → full scan) — no manual backfill; it must run before journal files are moved.
- Cleanup (server steps in plan): move `/var/log/journal/<id>/*.journal*` → `/var/lib/journal-old/`, empty `/var/hdd.log/journal/` mirror (log2ram `JOURNALD_AWARE=true`, `PATH_DISK=/var/log`), `rm` obsolete cursor; `/var/lib/journal-old` deleted only after owner confirms.
- verify-changes r1: 2 low (hour-truncated threshold → second-precision `ALSECS -gt 7200`; missing `admin-log` row in 03-troubleshooting warnings table) — fixed; r2: 2 findings on the new row itself (3 cells in 2-col table, `-rivi` spacing) — fixed verbatim per verifier suggestion.
- Permanently lost audit period: **2026-11-05 13:20 → ~2026-11-13 15:40** (journal holds nothing from that window; verified from file list).
- Root cause still unverified — two leads: (1) systemd ≥254 logs "Journal file uses a different sequence number ID, rotating" at every boot on stock systems (systemd issue #30092, not read in full); (2) log2ram's `JOURNALD_AWARE` rotation at shutdown. log2ram removal is not planned; revisit at the VPS move.

**Evidence**:
- Verified: `tsc --noEmit`, `eslint`, `prettier --check`, `bash -n` clean; `node --test` 116/116; `node --check` OK.
- Verified (owner on mini, commit `ef5a4a6` deployed): before-commit `cat-config` (size.conf sole custom drop-in) + journalctl count 908; `deploy` → `deployed ef5a4a6`, journald restarted 17:16:01, `/run/log/journal/<id>/system.journal` live; `file-check accept` → baseline 337; archiver recovery run `auth.log` 19→1030 (+1011, sorted, deduped, `TS=` written); journal files moved → `/var/lib/journal-old/` (22); `/var/hdd.log/journal/` emptied (0); cursor removed; `journalctl -n 5` shows current entries; second archiver run appended only new lines; `check` all OK with `Admin log · 0h ago`.
- Verified post-reboot (owner on mini): `journalctl -n 5` current-boot entries only; `find /var/log/journal /var/hdd.log/journal -type f | wc -l` → `0` (no restore by log2ram); `check` all OK (`network OK · machine OK`, `Admin log · 0h ago`); `save-admin-log.service` ran, `admin-log.status` `TS=1794669734`.
- `/var/lib/journal-old`: 22 files listed for owner, confirmed, deleted by owner.

**Execution Rules**: commit only after owner approval; server steps one at a time via HANDOFF.

**Current Status / TODOs**:
- [x] Config + archiver + check + tests + KI/manual docs
- [x] Local checks + verify-changes (3 rounds)
- [x] Owner: commit `ef5a4a6` + push + deploy; server steps 1–11 passed
- [x] Reboot test + `/var/lib/journal-old` confirmation/deletion

**Blockers**: None

**Files Modified**: dns/{manifest,system/journald-size.conf,scripts/system/save-admin-log.ts,scripts/check/check-all.sh}, tests/dns/scripts/entry.test.ts, docs/ki/{conventions.md,dns/{04-operations-and-deploy,05-monitoring-and-cli}.md}, docs/manual/{02-reference,03-troubleshooting,06-technologies}.md
**Plan**: `.agents/plans/2026-11-14-journald-ordering-fix.md`
**Git Context**: `ef5a4a6` fix journald ordering and admin audit stall (main, pushed)

**Verification Status**: Verified - verify-changes 3 rounds (4 low findings fixed; last fix applied verifier's suggested text verbatim); server verification passed incl. reboot test (owner on mini)
**Pushed**: Yes (`ef5a4a6`)
**Deployed**: Yes (`ef5a4a6` — owner `deploy` output)
**Status**: Done

## [2026-11-14 15:48] [nxd] [main] ts-core S3: six scheduled jobs to TypeScript

**Objective & Rationale**: Step S3 of `docs/plans/ts-core.md` — the six cron/systemd jobs `trim-stats`, `trim-caddy-log`, `public-stats`, `update-check`, `save-admin-log`, `file-check` move from bash to TypeScript run by Node 26, same names/output/files. No DNS-traffic path; cron/systemd/links retarget in the same commit; bash originals stay deployed until S12 (`deploy <prev>` rollback). `file-check` output is parsed by bash `check`/`details` until S8 → byte-identical required.

**Implementation Plan Summary**:
- Plan: `.agents/plans/2026-11-14-s3-jobs-no-service-impact.md` (owner-approved).
- Core: `context.ts` +8 server paths, `bin.ts` +5 (`find`/`xargs`/`sha256sum`/`awk`/`caddy`/`journalctl`), `stats.ts` +matchers/`statsAllTime`/`trimStats`, `format.ts` +`awkG6`/`isoLocal`, `fsx.ts` +`atomicWrite`/`rmForce`, new `checks/files.ts` (snapshot/diff/fileCheck), `cli.ts` runEntry stdout-EPIPE guard (bash SIGPIPE parity for `file-check | head -n1`).
- 6 `.ts` entries in `dns/scripts/system/` (exec bit, `runEntry`; save-admin-log `needsRoot: false`); `dns/cron/nxd` 3 path changes, `save-admin-log.service` 2 Exec lines, `dns/links` 2 targets, `public-root.caddy`/`check-extra.inc` comments.
- Tests: helpers +find/xargs/awk/journalctl/caddy fakes; units for stats/fsx/format/files; entry tests for all six incl. side-by-side JSON/UPD-ERR/status expectations (114 tests).
- Docs: KI core/dns/conventions + Finnish manuals `.sh`→`.ts` (7 lines, 02-reference + 03-troubleshooting).

**Walkthrough Summary**:
- Ports traced line-by-line vs the `.sh` specs + `stats.inc`; deviations in plan → Limits (`FC_DIR`/`FC_PATHS` env dropped per ts-core.md:114, `curl`→`fetch`+`redirect:'manual'`, awk `%.6g`/`cat`-concat approximations).
- verify-changes r1: 2 low — public-stats page-off ignored `rm -f` failure exit (set -e parity → `return 1`); file-check EPIPE under `| head` → runEntry stdout error guard. Both fixed; r2 on the delta: 0 findings.

**Evidence**:
- Verified: `tsc --noEmit`, `eslint`, `prettier --check` clean; `node --test` 114/114; `node --check` ×6 entries; exec bits on disk.
- Verified (owner on mini, this session): `deploy` → `deployed 24868a8`; `file-check accept` → baseline 337; `check` all OK (`Files · OK`); `command -v` all `/usr/bin`; `file-check` `.sh`/`.ts` diff empty; `update-check` UPD/ERR identical (`TS=` epoch differs per run, expected); `public-stats` page-off: both runs removed `stats.json`, exit 0; `trim-stats` fixture → only `_all` row kept; `save-admin-log` via systemctl → `auth.log` +1 line, exit 0; `trim-caddy-log` direct run exit 0 + fixtures (old `.gz`, `access*`/`pihole.log*` copies) deleted, controls kept.
- Note: journald on mini has no entries since 2026-11-05 (pre-existing, bash identical) — auth.log appends `-- No entries --` until journald records again.

**Execution Rules**: commit only after owner approval; server checks one at a time via HANDOFF.

**Current Status / TODOs**:
- [x] Core modules + 6 entries + deployed-file retargets + tests + KI/manual docs
- [x] Local checks + verify-changes (2 rounds, clean)
- [x] Owner: commit `24868a8` + push; `deploy` on mini → `file-check accept` (337) → `check` → all 7 plan test steps passed

**Blockers**: None

**Files Modified**: core/{bin,cli,context,fsx,stats}.ts, core/checks/files.ts, core/pure/format.ts, dns/{cron/nxd,links,caddy/public-root.caddy,systemd/save-admin-log.service,scripts/lib/check-extra.inc}, dns/scripts/system/{file-check,public-stats,save-admin-log,trim-caddy-log,trim-stats,update-check}.ts, tests/**, docs/ki/{conventions.md,core/{README,01-shared-core}.md,dns/{04-operations-and-deploy,05-monitoring-and-cli,06-conventions}.md}, docs/manual/{02-reference,03-troubleshooting}.md
**Plan**: `.agents/plans/2026-11-14-s3-jobs-no-service-impact.md`
**Git Context**: `24868a8` migrate scheduled jobs to typescript (main, pushed)

**Verification Status**: Verified - verify-changes (2 low findings, fixed; delta re-verified clean) + owner server checks
**Pushed**: Yes (`24868a8`)
**Deployed**: Yes (`24868a8` — owner `deploy` output)
**Status**: Done

## [2026-11-14] [nxd] [main] ts-core S2: 12 read-only commands to TypeScript

**Objective & Rationale**: Step S2 of `docs/plans/ts-core.md` — the 12 read-only commands (`commands`, `show-users`, `show-user`, `show-account(s)`, `show-profile`, `who-ecs`, `show-domains`, `usage`, `check-ports`, `reset-logs`, `debug-log`) move from bash to TypeScript run by Node 26, byte-identical output (Q12). Bash originals stay deployed until S12; `deploy <prev>` is the rollback. `debug-user` is S5, not S2.

**Implementation Plan Summary**:
- Plan: `.agents/plans/2026-11-14-s2-read-only-commands.md` (owner-approved after the `command -v` check → `/usr/bin/{pihole-FTL,journalctl,grep,tail,sudo}`).
- 15 new `core/` modules: `cli`/`context`/`elevate`/`bin`/`config`/`fsx`/`stats`, `checks/{since,ratelimit}`, `data/{users,accounts,limits,debug}`, `pihole/{db,own-domains}` (read side); `format.ts` +`localYmd/Hm/YmdHms`, `daysAgoYmd`, `compareVersion`, `cmpStr`, `readFields`.
- 12 `.ts` entries (`chmod +x`, `#!/usr/bin/env node`, `isMainModule` + `runEntry({needsRoot})`; `commands` is `needsRoot: false`); `dns/links` 12 bin targets `.sh`→`.ts`, all sbin links untouched.
- Tests: `tests/helpers.ts` fake Runner + temp-dir `ServerContext`; `tests/core/**` units; `tests/dns/scripts/entry.test.ts` all 12 entries (92 tests).
- Docs: KI-core-01 module table + entry-point pattern, core README status, KI-DNS-06 rewrite (TS shape + bash-until-S12), KI-DNS-05/02 related_files + usage row, conventions.md checklist +2 + threat-model TS bullet, Finnish manuals (01 §2.6, 02 file table note).

**Walkthrough Summary**:
- Ports traced line-by-line vs the `.sh` specs incl. `own-domains.inc`, `resolve-user.inc`, `stats.inc`, `ratelimit.inc`, `check-since.inc`, `rate-limit.sh` read path; deviations documented in plan → Limits (usage-error text drops `file: line N:`, exact-match user/profile resolution, `sort -V` approximation).
- verify-changes r1: 2 findings — medium: `ownList` wrongly `strict` (bash `own_db|sed|own_show_name` has no pipefail → degraded `· 0`/`  none` + exit 0 on pihole-FTL failure; fixed + regression test); low: manuals said "luettavat komennot" → "vain luku -komennot" (established term). Both fixed.

**Evidence**:
- Verified: `tsc --noEmit`, `eslint`, `prettier --check` clean; `node --test` 92/92; `node --check` ×12 entries; `git ls-files -s`-equivalent exec bits `-rwxr-xr-x` on disk; links diff = exactly 12 bin targets.
- Verified (owner on mini, this session): `deploy` → `deployed 2b34c2f`, 12 links repointed; `file-check accept` → baseline 330; `check` → all OK; all three side-by-side compare blocks empty diffs (`commands`, `show-users`, `show-accounts`, `usage`, `usage 7`, `check-ports`, `show-user`, `show-account`, `show-profile`, `who-ecs`, `show-domains`, `debug-log` old-vs-new, `reset-logs` → `counters reset: 2026-11-14 14:40:04` + epoch file).

**Execution Rules**: commit only after owner approval; server checks one at a time via HANDOFF.

**Current Status / TODOs**:
- [x] Core modules + 12 entries + links + tests + docs
- [x] Local checks + verify-changes (findings fixed)
- [x] Owner: commit `2b34c2f` + push; `deploy` on mini → `file-check accept` → `check` → side-by-side diffs all identical

**Blockers**: None

**Files Modified**: core/{bin,cli,config,context,elevate,fsx,stats}.ts, core/checks/{since,ratelimit}.ts, core/data/{users,accounts,limits,debug}.ts, core/pihole/{db,own-domains}.ts, core/pure/format.ts, dns/links, dns/scripts/{check/{check-ports,debug-log,reset-logs},system/commands,users/{show-account,show-accounts,show-domains,show-profile,show-user,show-users,usage,who-ecs}}.ts, tests/**, docs/ki/{conventions.md,core/{README,01-shared-core}.md,dns/{02-profiles-and-filtering,05-monitoring-and-cli,06-conventions}.md}, docs/manual/{01-manual,02-reference}.md
**Plan**: `.agents/plans/2026-11-14-s2-read-only-commands.md`
**Git Context**: `2b34c2f` migrate read-only commands to typescript (main, pushed)

**Verification Status**: Verified - verify-changes (2 findings, both fixed)
**Pushed**: Yes (`2b34c2f`)
**Deployed**: Yes (`2b34c2f` — owner `deploy` output)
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

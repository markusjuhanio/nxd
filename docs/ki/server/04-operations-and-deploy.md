---
id: KI-SERVER-04
domain: server
category: operations
tags: [deploy, git, backup, restore, cron, systemd, age, gpg]
related_files:
  - server/deploy.ts
  - server/deploy-scan.ts
  - server/deploy-apply.ts
  - server/manifest
  - server/links
  - commands/system/backup.ts
  - core/system/backups.ts
  - commands/system/restore-test.ts
  - core/system/restore.ts
  - server/cron/nxd
  - commands/checks/scan-worker.ts
  - commands/checks/scan-entries.ts
  - core/scamwatch/queue.ts
  - core/scamwatch/submit.ts
  - core/scamwatch/worker.ts
  - core/scamwatch/status.ts
  - core/lists/entries.ts
  - core/system/jobs.ts
  - server/apt/dnsdist-21.list
  - server/apt/dnsdist-21.pref
  - server/apt/dnsdist-21-pub.asc
  - server/apt/52unattended-dnsdist
  - server/apt/nodejs.list
  - server/apt/nodejs.pref
  - server/apt/nodesource-pub.asc
  - server/apt/53unattended-nodejs
  - server/systemd/caddy.service.d/hardening.conf
  - server/systemd/dnsdist.service.d/hardening.conf
  - server/system/logrotate-nxd
  - package.json
---

# Operations, Deploy, Schedules & Disaster Recovery

Version-controlled declarative deployment, automated asymmetric encrypted backups, strict data retention, and bare-metal disaster recovery procedures.

## 1. Declarative Deployment Engine (`deploy.ts` + `deploy-scan.ts` + `deploy-apply.ts`)

The engine is three files: `server/deploy.ts` is the entry/orchestrator (mode parse, pid lock, chdir, phase calls), `server/deploy-scan.ts` holds the manifest/links parsing + validation and the change scan + read-side phases, `server/deploy-apply.ts` holds preflight, snapshot/copy, the linter gate, the post-actions/links loops and the deploy record (imports one-way: apply → scan; deploy.ts → both).

- **Host Repository**: `/opt/nxd/repo` (read-only clone via GitHub deploy key `/root/.ssh/nxd-deploy`). The `deploy` link points at the deployed copy `/opt/nxd/dns/deploy.ts` (its own manifest file row — a link into the clone would dangle while an old commit is checked out); after `git fetch` + checkout it re-execs the checked-out `deploy.ts` once (`NXD_DEPLOY_REEXEC` guard), so the fetched version controls the deploy. A checked-out commit without `server/deploy.ts` re-execs its `dns/deploy.ts` (S11–S13 checkouts) instead — the rollback engines exist only inside old commits; a pre-S11 checkout (only `dns/deploy.sh`) fails with `no deploy script in checkout` since 4d-P5. The deployed engine picks the checked-out script by path, so a pre-S14 deployed engine doesn't know `server/deploy.ts` and fails with `no deploy script in checkout` on an S14+ checkout (the S14 upgrade itself, and coming forward again after a pre-S14 rollback parked the old engine) — cross the rename with `sudo node /opt/nxd/repo/server/deploy.ts` run directly.
- **Workflow**: Local edit -> `git push` -> SSH to `mini` -> run `deploy` -> interactive diff inspection -> confirm -> `file-check accept` -> `check`.
- **Manifest File ([`server/manifest`](../../../server/manifest))**:
  - Schema: `repo-path | target-path | owner:group | permissions | post-action`
  - `repo-path` is relative to the repo root and may point outside `server/` — `commands/` → `/opt/nxd/commands/` (S14), `core/` → `/opt/nxd/core/` and `package.json` → `/opt/nxd/package.json` (S1b; `package.json` carries `"type": "module"`, the ESM marker deployed `.ts` files resolve).
  - `dir` rows mirror the repo tree via `rsync -rlpc --delete --backup --backup-dir`: files that left the repo are deleted on the server, each first moved under `/var/lib/nxd-deploy/prev/<abs server path>`; change detection uses `--itemize-changes`, so attribute-only diffs (e.g. mode-only) mark the row changed.
  - Valid `post-action` types: `none`, `daemon-reload`, `ufw-reload`, `reload:<service>`, `restart:<service>`, `apt-install:<package>`, `npm-ci` — the payloads are pattern-checked: `apt-install:` accepts `^[a-z0-9][a-z0-9+.-]*$`, `reload:`/`restart:` accept `^[a-zA-Z0-9_.@][a-zA-Z0-9_.@-]*$` (a leading `-` is impossible, so option-shaped values like `apt-install:-oDpkg::…` or `restart:--force` fail), `npm-ci` takes no payload. A row whose `post-action` is outside this vocabulary fails the deploy before any copying, with the bad row printed; an empty field stays tolerated (skipped, not validated). The two Caddy rows carry `restart:caddy`, not `reload:` — a reload re-reads the Caddyfile but cannot pick up new `{env.*}` values (the unit's `EnvironmentFile` set is read only at daemon start).
  - systemd targets get implicit actions regardless of the row's `after` field (`deploy-apply.ts`:173-183): a changed file under `/etc/systemd/system/<svc>.service.d/` queues `daemon-reload` + `restart:<svc>` (the drop-in dir's basename names the unit), a changed `.timer` queues `daemon-reload` + `restart:<name.timer>`, and any other changed `/etc/systemd/system/` path queues `daemon-reload`. A `*.service.d` row's own `after` value (`daemon-reload` on the hardening drop-ins) therefore needs no restart verb.
  - Row paths are validated before the scan/copy loop in `apply`, `status` and `dry-run` alike: `repo-path` (`r`) must be relative and carry no `..` segment, `target-path` (`s`) must be absolute and carry no `..` segment — an invalid row fails the deploy printing `invalid path in server/manifest:` plus the bad row (same style as `invalid post-action in server/manifest:`).
- **Symlink Map ([`server/links`](../../../server/links))**:
  - Schema: `/usr/local/bin/<command> | <target-path>` — lines starting with `#` are skipped as comments, same as in `server/manifest`. Rows are validated: the link name must be a plain name directly under the bin or sbin dir (`/usr/local/bin`, `/usr/local/sbin` — from `ctx.binDir`/`ctx.sbinDir`, no `.`/`..` name) and the target path must sit under the deploy root `/opt/nxd/` (`dirname(ctx.repoDir)`) with no `..` segment; an invalid row fails the deploy before any copying, in `apply`, `status` and `dry-run` alike, printing `invalid link row in server/links:` plus the bad row — same style as the `invalid post-action in server/manifest:` check.
  - Exposes scripts as system-wide CLI tools without PATH pollution.
  - Stale-link cleanup (S11): symlinks in `/usr/local/{bin,sbin}` whose target starts with `/opt/nxd/` but whose link path is absent from `server/links` are removed — regular files and foreign-target links are never touched. Every pending removal (dir deletions + stale links) prints before the `(y/n)` prompt, and so does every link to create or repoint — one `  <link> -> <target>` line each, with ` (replaces an existing file)` appended when the link path holds a non-symlink file; a links-only repo change therefore no longer prints `server is in sync with the repo`.
- **Pre-Flight Validation & Automatic Rollback**:
  1. Validates runtime and syntax: Node major matches `REQUIRED_NODE_MAJOR` = 26 (`runEntry`/`assertRequiredNodeMajor`, pinned with `package.json` engines — conventions.md → Repo checklist), `node --check` on every `.ts` under `server/`, `commands/` and `core/`, sudoers format (`visudo -cf`), and the blocklist line patterns.
  2. Snapshots overwritten and `--delete`-removed targets to `/var/lib/nxd-deploy/prev` (`--backup-dir` for dir rows, `cp -p` for file rows).
  3. Copies files, fixes permissions, and executes linters — each fires when a changed file lands under the service's `/etc/` dir (`/etc/caddy/`, `/etc/dnsdist/`, `/etc/unbound/`, `/etc/ssh/`), so a config row with `after: none` still gets its check:
     - Caddy: `caddy adapt` (run with the service env files — `config.env` + `ovh.env` merged via `caddyEnvironment`, the same set `update-caddy`'s `caddy validate` uses and the unit's `EnvironmentFile` lines load)
     - dnsdist: `dnsdist --check-config`
     - unbound: `unbound-checkconf`
     - SSH: `sshd -t`
  4. `FAIL_ACTION`: If any linter fails, `deploy` halts, restores previous files from `/var/lib/nxd-deploy/prev` (recreating parents `--delete` removed), removes the files and directories the copy added (deepest first), and exits with error code before restarting daemons.
- **Package Sources**: dnsdist 2.1 comes from the PowerDNS repo (`deb [signed-by=…] https://repo.powerdns.com/debian trixie-dnsdist-21`, `server/apt/dnsdist-21.list`), pinned priority 600 over Debian's (`server/apt/dnsdist-21.pref`); auto-updates via `unattended-upgrades` (`server/apt/52unattended-dnsdist`); its public key is `server/apt/dnsdist-21-pub.asc` → `/etc/apt/keyrings/dnsdist-21-pub.asc` (fingerprint `9FAAA5577E8FCF62093D036C1B0C6205FD380FBB`). Node.js 26 comes from the NodeSource repo (`deb [signed-by=/etc/apt/keyrings/nodesource-pub.asc] https://deb.nodesource.com/node_26.x nodistro main`, `server/apt/nodejs.list`), pinned priority 600 over Debian's by repo host (`server/apt/nodejs.pref`, `Pin: origin deb.nodesource.com` — `Pin: origin` matches the site hostname, not the Release `Origin:` field, which is `. nodistro`); auto-updates via `unattended-upgrades` (`server/apt/53unattended-nodejs`, `site=deb.nodesource.com,component=main`). The NodeSource public key is `server/apt/nodesource-pub.asc` → `/etc/apt/keyrings/nodesource-pub.asc` (fingerprint `6F71 F525 2828 41EE DAF8 51B4 2F59 B5F9 9B1B E0B4`, verified against the repo's `InRelease` at S1a).
- **Apt install action**: manifest post-action `apt-install:<package>` runs `apt-get update && apt-get install -y <package>` in the actions loop (`deploy-apply.ts` `runPostActions`); the four nodejs apt files carry it so Node exists at the end of the deploy that introduces it. A failed install exits 1 with `apt update/install failed: <pkg>; recorded pending — the next deploy retries it` — the action is recorded as pending and retried automatically by the next deploy (see below). Node is first exercised by the pre-flight checks (S1b): `node --check` on `.ts` files and the major check against `package.json` engines (`deploy-apply.ts` `preflight`).
- **Npm ci action**: manifest post-action `npm-ci` runs `npm ci --omit=dev` with cwd = the deploy root (`dirname(ctx.repoDir)` = `/opt/nxd`, where the manifest places `package.json`, `package-lock.json` and the `api/` workspace) — the `package-lock.json` row carries it, so dependencies reinstall exactly when the lockfile changes; devDependencies stay off the server. First exercised by the API skeleton (phase 0 of `docs/plans/api-v1.md`): `api/` is an npm workspace of the root `package.json`, `nxd-api` runs `/opt/nxd/api/server.ts` as the unprivileged `nxd-api` user, and the `api/` dir row carries `restart:api.service` so changed API code restarts the service.
- **Pending actions (4d D4)**: `/var/lib/nxd-deploy/pending` records post-copy work a deploy left unfinished. `deploy` writes the merged action list to it before the file-copy loop — a deploy stopped mid-copy (dir `rsync` fail or `install`/`cp` throw) leaves it behind, and so does any later stop (thrown action, `apt-install`/`ufw-reload` `return 1`, kill) — and deletes it only after the links + stale-link loops, before `last`/`deploy.log` are written. The file's lines use the same post-action vocabulary as manifest rows (line 38) — a pending line outside it throws `unknown post-action: <x>` and the file survives for the next deploy. Its presence blocks the "server is in sync" early exit and prints `pending actions from the last failed deploy:` + one line per pending action + `  links` in `status`, `dry-run` and `apply` alike. The pending lines merge into the next deploy's action set (deduped + sorted, so overlaps run once) and the links step reruns. `ufw-reload` keeps its restore-previous-rules behavior; the pending file is not deleted on that path.
- **Deploy lock**: every non-`status` mode takes `/var/lib/nxd-deploy/deploy.lock` for the whole run (the parent holds it across the re-exec'd child) — a second concurrent `deploy` fails with `another deploy is running` and exit 1 before doing any work; `deploy status` takes no lock. The lock is the shared pid-file helper (`acquireFileLock`/`withFileLock`, `core/runtime/fsx.ts`): a dead holder's lock is reclaimed, release unlinks only on own pid. An exported `NXD_DEPLOY_REEXEC=1` in a root shell skips both the re-exec and the lock — the engine sets it only on its re-exec'd child; an owner-exported value runs the deployed (possibly stale) engine unlocked.

## 2. Retention Windows & Automated Schedules

### Retention Windows

| Target Data | Medium / File Location | Retention Window | Purge Mechanism |
| --- | --- | --- | --- |
| Per-query DNS logs | not stored | – | no full query logging anywhere (dnsdist/unbound); the daily stats counts and toggleable threat-hit lines are the only query data |
| Public page stats (service totals: today, 7 d, 30 d, all time) | `/run/nxd-public/stats.json` (tmpfs) | Overwritten every minute | `public-stats.ts` (cron) |
| Debug log (user-started only) | `/run/nxd-debug/<acct>-<user>.log` (tmpfs — the `acct/user` key with `/` swapped for `-`; lines `HH:MM:SS profile TYPE name result`) | ≤ 60 min | dnsdist deletes on expiry; `debug-user <account> <user> off` at once |
| Daily query sums per profile | `/var/lib/nxd-stats/` | 90 days | `trim-stats.ts` (cron 00:20) |
| Threat-category blocks (`HH:MM:SS acct/user profile name` per hit — the user field is the flat `acct/user` key, only when the profile's threat logging is on; off for new profiles) | `/var/lib/nxd-threats/<date>.log` (stage C1) | 90 days — same sweep as nxd-stats | `trim-stats.ts` (cron) |
| Daily service total `_all` | `/var/lib/nxd-stats/` | Kept (anonymous; "All time" on the public page) | – |
| Caddy Access Log | `/var/log/caddy/` | ~24 h (max 25 h) | Caddy rolls hourly (`roll_interval 1h`) and deletes rotated files older than `roll_keep_for 24h` itself |
| Systemd Journal | `journald` (RAM only, `/run/log/journal`) | Current boot, max 1 day / 30M | `/etc/systemd/journald.conf.d/size.conf` (`Storage=volatile`) |
| Admin Audit Logs | `/var/lib/admin-audit/` (`auth.log` rsyslog, `files.log` file-check, `data.log` store writes — `<iso> <actor> <what>` per database write since b2-1, no reader yet; `jobs/<name>` per-cron-job status files — overwritten each run, not rotated) | 23 days (the USB `admin-audit/` mirror is an `rsync -a --delete` copy — same window) | Logrotate: rotate 22 |
| Cron/deploy output logs | `/var/log/` — `dnsdist-cert.log`, `update-profile.log`, `trim-stats.log`, `backup.log`, `nxd-deploy.log` (the `>>` targets in `server/cron/nxd` + `ctx.deployLog`) | 8 weeks | Logrotate `/etc/logrotate.d/nxd` (`server/system/logrotate-nxd`): `weekly rotate 8 compress delaycompress missingok notifempty dateext create 644 root root` — rename+create, no `postrotate` (the writers open-append per run) |
| System USB Backups | USB drive `/mnt/backup` | 7 days | Cleaned by `backup` |
| Accounts | `/var/lib/nxd/data.sqlite` (`accounts` table; `accounts.lua` retired in b2-2) | Persistent | Explicit admin CLI command only |
| Users / Profiles | `/var/lib/nxd/data.sqlite` (`users`/`profiles` tables since b2-3) | Persistent | Explicit admin CLI command only |
| Own-Domain Rules | `/var/lib/nxd/data.sqlite` (`own_domains` — the rule set since C2-1) | Persistent | Explicit admin CLI command |
| SafeSearch addresses | `/var/lib/nxd/data.sqlite` (`safesearch` table since roadmap 4d D2 — `target`, comma-joined `ips`) | Derived — refills on the next `:17` cron run | `safesearch-update` (cron) |
| Blocklist catalog + fetch status | `/var/lib/nxd/data.sqlite` (`lists` table since roadmap 2b A3: url, category, `last_ok`/`name_count`/`last_error`) | Persistent | `LIST_SOURCES` catalog + `lists-update` (cron) |
| Downloaded blocklist copies | `/var/lib/nxd/lists/` (`<sha256(url)[:16]>.txt`, roadmap 2b A3) | Re-downloadable — not backed up; refetch with `sudo lists-update` | `lists-update` overwrites on change, sweeps orphans |
| CDB bundle versions | `/var/lib/nxd/bundle/v<n>/` + `current` symlink (`blocklist.cdb`, `users.cdb`, `config.cdb`, `MANIFEST`, roadmap 2b A4 + stage C1) | Regenerated, not backed up — the newest 3 versions kept; rebuild with `sudo bundle-build` | every `writeStore` commit refreshes `users.cdb`+`config.cdb` together (`safesearch-update` writes the `safesearch` table through `writeStore` since roadmap 4d D2), every non-empty `lists-update` refreshes `blocklist.cdb` — as does every `scan-entries` add/remove, the scan-worker's expiry sweep (roadmap 6d-1) and the scan pipeline's candidate auto-publish/early close (roadmap 6d-2) |
| Limits | `/var/lib/nxd/data.sqlite` (`limits` table since b2-1; `data/limits.lua` deleted C2-2) | Persistent | Explicit admin CLI command only |
| Rate Limit Counters | `/run/dnsdist/` | Process lifetime | In-memory RAM runtime |
| Scan entries | `/var/lib/nxd/data.sqlite` (`scan_entries` table since roadmap 6d-1 — renamed 2026-11-28: `scam_entries` → `block_entries` → `scan_entries` — host, brand key, state `active`/`expired`/`closed`, epoch-ms expiry, `source` `manual`/`scan`) | Persistent — expiry is a state flip, not a delete; expired rows lift the block at the next republish. Since roadmap 6d-2 a scan `candidate` verdict auto-publishes a 7-day `source='scan'` row (skipped on `closed` rows and active `manual` rows — owner choices win), and such rows are revalidated by a background rescan before expiry (a `rejected` rescan or an official/whitelisted/nonexistent precheck closes the scan-sourced entry early — `manual` rows are never auto-closed; a repeated `candidate` extends the expiry) — manual rows never revalidate | `scan-entries` add/remove + the scan pipeline auto-publish + the `scan-worker` every-minute sweep |
| Scan queue + scan evidence | `/var/lib/nxd-scan/` (`queue.sqlite` — the `scan_queue` rows + the `scan_discovery` seen table since roadmap 6b — scan JSON/review files) | Operational evidence — not account state and not backed up; queued rows older than 7 days are removed, completed/error rows and artifacts have no automatic cleanup yet; `scan_discovery` entries are pruned after 90 days by `scan-discover` | `scan-worker.ts` (cron every minute) |
| WireGuard PSK rollback copies + rotation stamps | `/etc/wireguard/psk-backups/<ms>-<ip>/<name>_psk` (the old shared key only — mode 600 inside a mode-700 dir, never auto-deleted) + `/etc/wireguard/psk-state/<name>` (rotation/rollback completion ms, mode 600) + `.wg-psk.lock` (transient) | Persistent — old rollback copies accumulate by design; all inside `/etc/wireguard`, so the encrypted USB backup (`BACKUP_SOURCE_PATHS`) and the hourly file-check snapshot cover them | `wg-psk rotate`/`rollback` (roadmap 12 stage 1) |

### Scheduled Automation Matrix

| Schedule | Job / Script | Execution Context | Action / Invariant |
| --- | --- | --- | --- |
| Continuous (~1s) | bundle MANIFEST poll | dnsdist internal loop | Reloads the cdb stores on a bundle version change (stage C1). |
| Continuous | `rsyslog` | Daemon | Writes `auth,authpriv.*` events (ssh, sudo, login) to `/var/lib/admin-audit/auth.log` as they happen; fed by journald `ForwardToSyslog` |
| Every minute | `public-stats.ts` | Cron (`/etc/cron.d/nxd`) | Writes `_all` totals (today, 7 d, 30 d, all time) to `/run/nxd-public/stats.json` while the public page is on; removes it when off. |
| Every minute | `scan-worker.ts` | Cron (`/etc/cron.d/nxd`) | Takes the private scan worker lock, flips expired `scan_entries` rows and republishes `blocklist.cdb` when any flipped (roadmap 6d-1), queues revalidations — one background rescan per `source='scan'` entry expiring within 24 h (roadmap 6d-2) — expires old queued rows, recovers crashed `scanning` rows and scans at most one queued host when the scan budgets allow it; a `candidate` verdict auto-publishes a 7-day scan entry (6d-2). Silent on success; scan failures are queue data, not cron failures. |
| Every 5 min | `ovh-dyn.ts` | Cron (`/etc/cron.d/nxd`) | Tracks dynamic WAN IP and updates two OVH DynHost `A` records (`dns.nxd.fi` + `nxd.fi`, separate logins) — one labeled line each in `/var/log/ovh-dyn.log`. |
| Hourly at `:00` | `file-check` | Cron (`/etc/cron.d/nxd`) | Snapshots watched config paths and diffs them against the baseline (`files.log`); no generated `.lua` data file is left in the watched set — the store-generated `data/*.lua` set was deleted with C2-2 (`lua-drift` verify with it) and cron-made `safesearch.lua` left at roadmap 4d D2. |
| Hourly at `:17` | `safesearch-update.ts` | Cron | Resolves SafeSearch A/AAAA targets via local unbound; rewrites the store's `safesearch` table via `writeStore` only when the sorted addresses change (keeps `data.log` quiet; the republish refreshes `config.cdb`'s `safe/` keys). |
| Hourly at `:23` | `scan-discover.ts` | Cron (`/etc/cron.d/nxd`) | Fetches the crt.sh CT log queries, the Traficom RSS feed and the PhishTank verified-online CSV, keeps hosts containing a brand keyword and queues them as `background` lane scan rows (cap 50); a failing source does not fail the job unless every source fails (roadmap 6b). Output discarded (`>/dev/null`). |
| Daily 00:20 | `trim-stats.ts` | Cron (`/etc/cron.d/nxd`) | Drops `/var/lib/nxd-stats` profile rows older than 90 days (keeps `_all`) — the retention sweep; output → `/var/log/trim-stats.log`. |
| Daily 07:15 | `update-check.ts` | Cron (`/etc/cron.d/nxd`) | Fetches the newest Caddy release (GitHub API) and writes `/var/lib/nxd-updates/status` (`TS`/`UPD`/`ERR`) — `check`'s `Updates` row and `update`/`update-check` warns read it (KI-SERVER-05); Caddy only. |
| Nightly (~00:00–01:00) | `logrotate` | Systemd timer (`logrotate.timer`) | Runs system logrotate (admin-audit logs, `/etc/logrotate.d/nxd` cron/deploy logs etc.); Debian's timer spreads the run across the first hour. |
| Four times daily (05:50, 11:50, 17:50, 23:50) | `lists-update.ts` | Cron (`/etc/cron.d/nxd`) | Downloads the `lists`-table urls to `/var/lib/nxd/lists/` (roadmap 2b A3 — the input files the CDB generator reads); keeps the last good file on failure. A non-empty run also republishes `blocklist.cdb` into the next bundle version — the only blocklist sync since C1 (`pihole -g` died with the stopped FTL; Pi-hole was uninstalled at C2-3). |
| Nightly (~03:30) | `backup.ts` | Cron (`/etc/cron.d/nxd`) | Generates asymmetric `age` encrypted backup to USB disk. |
| Nightly (06:00-07:00)| `unattended-upgrades`| Systemd timer | Installs Debian security patches automatically; also dnsdist updates from the PowerDNS repo (`origin=PowerDNS,codename=trixie-dnsdist-21`, allowed by `server/apt/52unattended-dnsdist`) and nodejs updates from NodeSource (`site=deb.nodesource.com,component=main`, allowed by `server/apt/53unattended-nodejs`). `update-check.ts` covers only Caddy — dnsdist and nodejs have no `check` update warning. |
| Sunday 04:00 | `sync-dnsdist-cert.ts` | Cron | Verifies the renewed cert/key pair parses and matches before copying it to dnsdist and restarting — a bad pair fails the command and leaves the running cert alone. |
| Sunday 04:30 | `update-all-profiles.ts` | Cron | Re-renders all iOS `.mobileconfig` profiles. |
| ~30d to expiry | ACME DNS-01 | Caddy daemon | Renews wildcard certificate via OVH API. |

Six of the cron jobs — `public-stats`, `scan-worker`, `scan-discover`, `safesearch-update`, `lists-update`, `trim-stats` — wrap their run in `runJob` (`core/system/jobs.ts`) and write `/var/lib/admin-audit/jobs/<name>` (`OK=`/`ERR=`/`MSG=`); `check`'s `Jobs` row reads them (KI-SERVER-05). The other cron jobs keep their own signals.

## 3. Encrypted Backup Architecture

| Dimension | `backup` (nightly cron + on demand) |
| --- | --- |
| **Trigger** | Automated via cron (`/etc/cron.d/nxd`, 03:30); the same command runs by hand: `sudo backup`. |
| **Encryption** | **Asymmetric `age`** using the post-quantum `age1pq1…` public key in `/opt/nxd/dns/backup-recipient.txt`; `programPaths.age` runs the hand-installed upstream `/usr/local/bin/age` v1.3.2 — a manual install outside `server/manifest` and apt (no automatic security updates), Debian's `/usr/bin/age` 1.2.1 stays untouched as the rollback path. |
| **Target Medium** | External USB drive (`/mnt/backup/infra/`). |
| **Filename** | `infra-backup-YYYY-MM-DD.tgz.age` |
| **Retention** | Rolling 7-day retention on media. |

A successful run writes `TS=<epoch>` to `/var/lib/admin-audit/backup.status`; `check` warns `backup` when the last archive is over 36 hours old or the status file is missing (see KI-SERVER-05). Six cron jobs (`public-stats`, `scan-worker`, `scan-discover`, `safesearch-update`, `lists-update`, `trim-stats`) write the same-convention record to `/var/lib/admin-audit/jobs/<name>` (`OK=`/`ERR=`/`MSG=`) via `runJob`; `check` warns `jobs` when a status file is missing, stale (public-stats 10 min, scan-worker 10 min, scan-discover 3 h, safesearch-update 3 h, lists-update 9 h, trim-stats 36 h) or reports a failed run, and shows a derived `fail bundle` entry on bundle drift. Older `.gpg` backups taken before the merge stay decryptable — `restore-test` still reads them.

The file list in `backups.ts` (`BACKUP_SOURCE_PATHS`) includes the apt repo config — `etc/apt/sources.list.d`, `etc/apt/preferences.d`, `etc/apt/keyrings` — so a restore can reinstall dnsdist (and Node) without fetching keys by hand; older backups lack these dirs.

The archive's `state/` dir also carries `data.sqlite` — a consistent `node:sqlite` `backup()` snapshot of `/var/lib/nxd/data.sqlite` (root-only business data, mode 600) taken by `snapshotDatabaseIntoBackup` in `core/system/backups.ts` — plus a `data-db.txt` note recording `snapshot`, `absent` (no store on the server) or `failed` (the snapshot error never fails the backup). The snapshot covers every table (`accounts`, `users`/`profiles`, `limits`, `debug_expiries`, `own_domains`, `lists`, `safesearch`); C2-2 deleted `data-import` — a backup whose snapshot is absent or `failed` has no data recovery path left (users/profiles/accounts must be recreated).

### Storage Isolation Security Model
- USB storage mount in `/etc/fstab` uses options: `noauto,nofail,noatime`.
- Filesystem remains unmounted when idle (blocks ransomware / unauthorized file modifications).
- `backup` mounts `/mnt/backup` when it is not already mounted, writes the archive, and unmounts unconditionally — in a `finally` plus SIGINT/SIGTERM/SIGHUP handlers (`core/runtime/signals.ts`), the bash `trap ... EXIT` parity — so a disk that was already mounted before the run is unmounted too, and unmounting is guaranteed even on execution crashes and signals.
- **Key Isolation**: Server only stores the public key. Private key is kept offline on administrator workstation. Compromise of root on `mini` cannot decrypt existing backups.
- **Restore test**: `restore-test.ts` runs on the Mac (`fnm exec --using=.node-version -- node ~/nxd/commands/system/restore-test.ts …`) against a local backup copy (`.gpg` via gpg prompt, `.age` via `--key`): decrypts into a temp dir, PASS/FAIL-checks every item the §4 runbook and `manual/05-recovery.md` consume, prints no secrets, deletes the temp copy. A symlinked member is flagged, not followed (needed → FAIL `symlinked path in archive`, info → `symlinked (not followed)`). Member names are pre-scanned before any extraction: an absolute name or a `..` segment marks the archive unsafe and extraction is skipped (`files.tgz` → FAIL `unsafe member name in archive`; the outer archive → `FAIL extract: outer archive has unsafe member names`). Checks contents only — a full restore is still untested until the VPS move.

## 4. Disaster Recovery & Node Reconstruction Runbook

To recover from complete hardware failure onto fresh Debian 13 amd64 (`192.168.0.99`):

### 1. Provision Packages
```bash
sudo apt update && sudo apt install -y unbound ufw tlp rsyslog lm-sensors \
  dnsdist wireguard pivpn git jq tmux age
```

### 2. Decrypt & Restore Tree
```bash
age -d -i age-private-key.txt infra-backup-YYYY-MM-DD.tgz.age | tar xz
mkdir files && sudo tar xzf files.tgz -C files
cd files
sudo cp -a etc home opt srv usr var /
sudo systemctl daemon-reload
```

Debian's packaged `age` (1.2.1) cannot open the new `age1pq1` backups — the machine that decrypts needs `age` ≥ 1.3.0 (the Mac already runs v1.3.2). A rebuilt server also needs the encrypt side back: `programPaths.age` points to `/usr/local/bin/age`, a manual upstream install outside `server/manifest` and apt, so `backup` stays broken until it is reinstalled per `docs/manual/05-recovery.md`. Old `age1…` backups stay classically protected (not re-encrypted) and still need the old private key.

Backups taken since roadmap 2(b1) also carry `state/data.sqlite` — the consistent snapshot of the store, at the extracted archive root next to `files.tgz` (`../state/` from inside `files/`). Restore it with `sudo install -m 600 -o root -g root ../state/data.sqlite /var/lib/nxd/data.sqlite` (create `/var/lib/nxd` traverse-only 711 first if needed; backups predating 2b1 (or with a `failed` snapshot) lack the file — recreate accounts/users/profiles/limits with the commands, there is no import path since C2-2). The CDB bundle (`/var/lib/nxd/bundle/`) is not backed up either: it regenerates itself — `users.cdb`+`config.cdb` on the first store write, `blocklist.cdb` on the next `lists-update`, or all at once with `sudo bundle-build`. `/var/lib/nxd-scan/` (the scan queue and scan evidence) is operational evidence outside backup and restore; a rebuilt node starts with an empty private scan queue. The restore also brings `/etc/unbound/unbound.conf.d/host-threads.conf` with the old machine's `num-threads` — set it to the new host's CPU count (`nproc`).

### 3. Install Node.js
Backups taken after Node was added carry the NodeSource repo in `etc/apt` (list, pin, key), so `sudo apt-get update && sudo apt-get install -y nodejs` installs Node 26 (`node --version` → v26.x). Older backups lack it: copy `server/apt/nodejs.list`, `nodejs.pref` and `nodesource-pub.asc` from the repo clone to `/etc/apt/sources.list.d/`, `/etc/apt/preferences.d/` and `/etc/apt/keyrings/` first and check the key fingerprint `6F71 F525 2828 41EE DAF8 51B4 2F59 B5F9 9B1B E0B4`. Node is needed before `deploy` can run the TS checks (S1b on).

### 4. Rebuild Custom Caddy
```bash
sudo /opt/nxd/commands/system/update-caddy.ts
```

### 5. Enforce Permissions & Reload Services
```bash
sudo chown -R root:_dnsdist /opt/nxd/dns/data
sudo chmod 750 /opt/nxd/dns/data
sudo sync-dnsdist-cert
sudo ufw reload
```

### 6. Health Verification
```bash
check
# Success output: network OK · machine OK
```

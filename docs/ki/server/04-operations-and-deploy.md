---
id: KI-SERVER-04
domain: server
category: operations
tags: [deploy, git, backup, restore, cron, systemd, age, gpg]
related_files:
  - server/deploy.ts
  - server/manifest
  - server/links
  - commands/system/backup-disk.ts
  - core/system/backup-disk.ts
  - commands/system/backup-infra.ts
  - core/system/backup-infra.ts
  - commands/system/restore-test.ts
  - core/system/restore-test.ts
  - server/cron/nxd
  - server/apt/dnsdist-21.list
  - server/apt/dnsdist-21.pref
  - server/apt/52unattended-dnsdist
  - server/apt/nodejs.list
  - server/apt/nodejs.pref
  - server/apt/nodesource-pub.asc
  - server/apt/53unattended-nodejs
  - package.json
---

# Operations, Deploy, Schedules & Disaster Recovery

Version-controlled declarative deployment, automated asymmetric encrypted backups, strict data retention, and bare-metal disaster recovery procedures.

## 1. Declarative Deployment Engine (`deploy.ts`)

- **Host Repository**: `/opt/nxd/repo` (read-only clone via GitHub deploy key `/root/.ssh/nxd-deploy`). The `deploy` link points at the deployed copy `/opt/nxd/dns/deploy.ts` (its own manifest file row — a link into the clone would dangle while an old commit is checked out); after `git fetch` + checkout it re-execs the checked-out `deploy.ts` once (`NXD_DEPLOY_REEXEC` guard), so the fetched version controls the deploy. A checked-out commit without `server/deploy.ts` re-execs its `dns/deploy.ts` (S11–S13 checkouts) or `dns/deploy.sh` (pre-S11) instead — the rollback engines exist only inside old commits. The deployed engine picks the checked-out script by path, so a pre-S14 deployed engine doesn't know `server/deploy.ts` and fails with `no deploy script in checkout` on an S14+ checkout (the S14 upgrade itself, and coming forward again after a pre-S14 rollback parked the old engine) — cross the rename with `sudo node /opt/nxd/repo/server/deploy.ts` run directly.
- **Workflow**: Local edit -> `git push` -> SSH to `mini` -> run `deploy` -> interactive diff inspection -> confirm -> `file-check accept` -> `check`.
- **Manifest File ([`server/manifest`](../../../server/manifest))**:
  - Schema: `repo-path | target-path | owner:group | permissions | post-action`
  - `repo-path` is relative to the repo root and may point outside `server/` — `commands/` → `/opt/nxd/commands/` (S14), `core/` → `/opt/nxd/core/` and `package.json` → `/opt/nxd/package.json` (S1b; `package.json` carries `"type": "module"`, the ESM marker deployed `.ts` files resolve).
  - `dir` rows mirror the repo tree via `rsync -rlpc --delete --backup --backup-dir`: files that left the repo are deleted on the server, each first moved under `/var/lib/nxd-deploy/prev/<abs server path>`; change detection uses `--itemize-changes`, so attribute-only diffs (e.g. mode-only) mark the row changed.
  - Valid `post-action` types: `none`, `daemon-reload`, `ufw-reload`, `reload:<service>`, `restart:<service>`, `gravity`, `pihole-config`, `apt-install:<package>`.
- **Symlink Map ([`server/links`](../../../server/links))**:
  - Schema: `/usr/local/bin/<command> | <target-path>`
  - Exposes scripts as system-wide CLI tools without PATH pollution.
  - Stale-link cleanup (S11): symlinks in `/usr/local/{bin,sbin}` whose target starts with `/opt/nxd/` but whose link path is absent from `server/links` are removed — regular files and foreign-target links are never touched. Every pending removal (dir deletions + stale links) prints before the `(y/n)` prompt.
- **Pre-Flight Validation & Automatic Rollback**:
  1. Validates runtime and syntax: Node major matches `NODE_MAJOR` = 26 (`runEntry`/`assertNodeMajor`, pinned with `package.json` engines — conventions.md → Repo checklist), `node --check` on every `.ts` under `server/`, `commands/` and `core/`, sudoers format (`visudo -cf`), and the blocklist/settings line patterns.
  2. Snapshots overwritten and `--delete`-removed targets to `/var/lib/nxd-deploy/prev` (`--backup-dir` for dir rows, `cp -p` for file rows).
  3. Copies files, fixes permissions, and executes linters:
     - Caddy: `caddy adapt`
     - dnsdist: `dnsdist --check-config`
     - unbound: `unbound-checkconf`
     - SSH: `sshd -t`
  4. `FAIL_ACTION`: If any linter fails, `deploy` halts, restores previous files from `/var/lib/nxd-deploy/prev` (recreating parents `--delete` removed), and exits with error code before restarting daemons.
- **Package Sources**: dnsdist 2.1 comes from the PowerDNS repo (`deb [signed-by=…] http://repo.powerdns.com/debian trixie-dnsdist-21`, `server/apt/dnsdist-21.list`), pinned priority 600 over Debian's (`server/apt/dnsdist-21.pref`); auto-updates via `unattended-upgrades` (`server/apt/52unattended-dnsdist`). Node.js 26 comes from the NodeSource repo (`deb [signed-by=/etc/apt/keyrings/nodesource-pub.asc] https://deb.nodesource.com/node_26.x nodistro main`, `server/apt/nodejs.list`), pinned priority 600 over Debian's by repo host (`server/apt/nodejs.pref`, `Pin: origin deb.nodesource.com` — `Pin: origin` matches the site hostname, not the Release `Origin:` field, which is `. nodistro`); auto-updates via `unattended-upgrades` (`server/apt/53unattended-nodejs`, `site=deb.nodesource.com,component=main`). The NodeSource public key is `server/apt/nodesource-pub.asc` → `/etc/apt/keyrings/nodesource-pub.asc` (fingerprint `6F71 F525 2828 41EE DAF8 51B4 2F59 B5F9 9B1B E0B4`, verified against the repo's `InRelease` at S1a).
- **Apt install action**: manifest post-action `apt-install:<package>` runs `apt-get update && apt-get install -y <package>` in the actions loop (`deploy.ts`); the four nodejs apt files carry it so Node exists at the end of the deploy that introduces it. A failed install is not retried by the next deploy (the apt files are already copied, so the manifest diff is empty and `deploy` reports "in sync"); finish it by hand with `apt-get update && apt-get install -y <package>` — sources, pin and key are already in place. Node is first exercised by the pre-flight checks (S1b): `node --check` on `.ts` files and the major check against `package.json` engines (`deploy.ts`).

## 2. Retention Windows & Automated Schedules

### Retention Windows

| Target Data | Medium / File Location | Retention Window | Purge Mechanism |
| --- | --- | --- | --- |
| DNS Query History | not stored | – | Pi-hole: `misc.privacylevel 3` (anonymous mode); query database disabled (`database.maxDBdays 0`) |
| Pi-hole Query Log | not written | – | `dns.queryLogging false` |
| Pi-hole text log: home DHCP events (device name, MAC, IP) and dnsmasq errors | `/var/log/pihole/pihole.log` | Until midnight | logrotate daily, rotate 0 |
| Public page stats (service totals: today, 7 d, 30 d, all time) | `/run/nxd-public/stats.json` (tmpfs) | Overwritten every minute | `public-stats.ts` (cron) |
| Debug log (user-started only) | `/run/nxd-debug/` (tmpfs) | ≤ 60 min | dnsdist deletes on expiry; `debug-user <user> off` at once |
| Daily query sums per profile | `/var/lib/nxd-stats/` | 90 days | `trim-stats.ts` (cron 00:20) |
| Threat-category blocks (`HH:MM:SS user profile name` per hit) | `/var/lib/nxd-threats/<date>.log` (stage C1) | 90 days — same sweep as nxd-stats | `trim-stats.ts` (cron) |
| Daily service total `_all` | `/var/lib/nxd-stats/` | Kept (anonymous; "All time" on the public page) | – |
| Caddy Access Log | `/var/log/caddy/` | ~24 h (max 25 h) | Caddy rolls hourly (`roll_interval 1h`) and deletes rotated files older than `roll_keep_for 24h` itself |
| Systemd Journal | `journald` (RAM only, `/run/log/journal`) | Current boot, max 1 day / 30M | `/etc/systemd/journald.conf.d/size.conf` (`Storage=volatile`) |
| Admin Audit Logs | `/var/lib/admin-audit/` (`auth.log` rsyslog, `files.log` file-check, `data.log` store writes — `<iso> <actor> <what>` per database write since b2-1, no reader yet) | 23 days (+7 on backup)| Logrotate: rotate 22 |
| System USB Backups | USB drive `/mnt/backup` | 7 days | Cleaned by `backup-disk` |
| Accounts | `/var/lib/nxd/data.sqlite` (`accounts` table; `accounts.lua` retired in b2-2) | Persistent | Explicit admin CLI command only |
| Users / Profiles | `/var/lib/nxd/data.sqlite` (`users`/`profiles` tables; `data/users.lua` generated since b2-3) | Persistent | Explicit admin CLI command only |
| Own-Domain Rules | `/var/lib/nxd/data.sqlite` (`own_domains` mirror of Pi-hole `domainlist` since roadmap 2b A2) | Persistent | Explicit admin CLI command + `own-domains-import` |
| Blocklist catalog + fetch status | `/var/lib/nxd/data.sqlite` (`lists` table since roadmap 2b A3: url, category, `last_ok`/`name_count`/`last_error`) | Persistent | `lists-import apply` + `lists-update` (cron) |
| Downloaded blocklist copies | `/var/lib/nxd/lists/` (`<sha256(url)[:16]>.txt`, roadmap 2b A3) | Re-downloadable — not backed up; refetch with `sudo lists-update` | `lists-update` overwrites on change, sweeps orphans |
| CDB bundle versions | `/var/lib/nxd/bundle/v<n>/` + `current` symlink (`blocklist.cdb`, `users.cdb`, `config.cdb`, `MANIFEST`, roadmap 2b A4 + stage C1) | Regenerated, not backed up — the newest 3 versions kept; rebuild with `sudo bundle-build` | every `writeStore` commit refreshes `users.cdb`+`config.cdb` together, a changed `safesearch-update` refreshes `config.cdb`, every non-empty `lists-update` refreshes `blocklist.cdb` |
| Limits | `/opt/nxd/dns/data/limits.lua` generated from `/var/lib/nxd/data.sqlite` | Persistent | Explicit admin CLI command only |
| Rate Limit Counters | `/run/dnsdist/` | Process lifetime | In-memory RAM runtime |

### Scheduled Automation Matrix

| Schedule | Job / Script | Execution Context | Action / Invariant |
| --- | --- | --- | --- |
| Continuous (~3s) | Lua config poll | dnsdist internal loop | Reloads `users.lua`, `limits.lua`, `safesearch.lua` on change. |
| Continuous | `rsyslog` | Daemon | Writes `auth,authpriv.*` events (ssh, sudo, login) to `/var/lib/admin-audit/auth.log` as they happen; fed by journald `ForwardToSyslog` |
| Every minute | `public-stats.ts` | Cron (`/etc/cron.d/nxd`) | Writes `_all` totals (today, 7 d, 30 d, all time) to `/run/nxd-public/stats.json` while the public page is on; removes it when off. |
| Every 5 min | `ovh-dyn.ts` | Cron (`/etc/cron.d/nxd`) | Tracks dynamic WAN IP and updates OVH DynHost `A` record. |
| Hourly at `:00` | `file-check` | Cron (`/etc/cron.d/nxd`) | Snapshots watched config paths and diffs them against the baseline (`files.log`); the store-generated `data/users.lua`/`limits.lua`/`debug.lua` are excluded since b3-3 (`check`'s `lua-drift` verifies them against the store instead — `safesearch.lua` stays watched). |
| Hourly at `:17` | `safesearch-update.ts` | Cron | Resolves SafeSearch A/AAAA targets via local unbound; replaces the file only when the sorted addresses change (keeps `file-check` quiet). |
| Midnight (00:00) | `logrotate` | Cron | Flushes Pi-hole plaintext logs. |
| Four times daily (05:50, 11:50, 17:50, 23:50) | `lists-update.ts` | Cron (`/etc/cron.d/nxd`) | Downloads the `lists`-table urls to `/var/lib/nxd/lists/` (roadmap 2b A3 — the input files the CDB generator reads); keeps the last good file on failure. A non-empty run also republishes `blocklist.cdb` into the next bundle version — the only blocklist sync since C1 (`pihole -g` is gone; a rollback re-deploys the line). |
| Nightly (~03:30) | `backup-disk.timer` | Systemd timer | Generates asymmetric `age` encrypted backup to USB disk. |
| Nightly (06:00-07:00)| `unattended-upgrades`| Systemd timer | Installs Debian security patches automatically; also dnsdist updates from the PowerDNS repo (`origin=PowerDNS,codename=trixie-dnsdist-21`, allowed by `server/apt/52unattended-dnsdist`) and nodejs updates from NodeSource (`site=deb.nodesource.com,component=main`, allowed by `server/apt/53unattended-nodejs`). `update-check.ts` covers only Caddy and Pi-hole — dnsdist and nodejs have no `check` update warning. |
| Sunday 04:00 | `sync-dnsdist-cert.ts` | Cron | Copies renewed Let's Encrypt certificates to dnsdist; restarts. |
| Sunday 04:30 | `update-all-profiles.ts` | Cron | Re-renders all iOS `.mobileconfig` profiles. |
| Sunday 04:36 | `pihole -g` | Pi-hole's own cron | Pi-hole's built-in weekly run — inert while pihole-FTL is stopped (C1). |
| ~30d to expiry | ACME DNS-01 | Caddy daemon | Renews wildcard certificate via OVH API. |

## 3. Encrypted Backup Architecture

| Dimension | Automated Nightly (`backup-disk`) | Manual Emergency (`backup-infra`) |
| --- | --- | --- |
| **Trigger** | Automated via `backup-disk.timer` (03:30). | Manual invocation: `sudo backup-infra`. |
| **Encryption** | **Asymmetric `age`** using public key in `/opt/nxd/dns/backup-recipient.txt`. | **Symmetric `gpg`** prompted for passphrase. |
| **Target Medium** | External USB drive (`/mnt/backup`). | Local user home directory; pulled via SCP. |
| **Filename** | `infra-backup-YYYY-MM-DD.tgz.age` | `infra-backup-YYYY-MM-DD.tgz.gpg` |
| **Retention** | Rolling 7-day retention on media. | 30 days manual workstation retention. |

A successful manual run also writes `TS=<epoch>` to `/var/lib/admin-audit/manual-backup.status`; the `auto` path does not. `check` warns `manual-backup` when the recorded run is over 14 days old or the file is missing (see KI-SERVER-05).

A failed teleporter export does not abort the backup: `backup-infra` still writes the archive but exits 1. `backup-disk` continues its post-steps and records `TELEPORTER=missing` in `backup.status`, a manual run records the same key in `manual-backup.status`; `check` warns `teleporter` and both `check`/`details` flag the rows ` · teleporter missing` (see KI-SERVER-05).

The file list in `backup-infra.ts` (`LIST_PATHS`) includes the apt repo config — `etc/apt/sources.list.d`, `etc/apt/preferences.d`, `etc/apt/keyrings` — so a restore can reinstall dnsdist (and Node) without fetching keys by hand; older backups lack these dirs.

The archive's `state/` dir also carries `data.sqlite` — a consistent `node:sqlite` `backup()` snapshot of `/var/lib/nxd/data.sqlite` (root-only business data, mode 600) taken by `snapshotDataDb` in `core/system/backup-infra.ts` — plus a `data-db.txt` note recording `snapshot`, `absent` (no store on the server) or `failed` (the snapshot error never fails the backup). Since roadmap 2(b2-1) the snapshot is authoritative for the `limits` table, since 2(b2-2) for `accounts`, since 2(b2-3) for `users`/`profiles` and since 2(b2-4) for `debug_expiries`; the `.lua` files inside `files.tgz` are generated output, not sources. Roadmap 2b A2 added `own_domains`/`lists` to the snapshot — `data-import` never rebuilds them (`own_domains` restores as snapshotted; `own-domains-import apply` resyncs it from the restored gravity.db — since A3 `lists` restores the same way and its downloaded `/var/lib/nxd/lists/` files refetch with `sudo lists-update`). `data-import` still round-trips `users.lua`/`limits.lua`/`debug.lua` into the store (it never reads `accounts.lua` — a backup whose snapshot is absent or `failed` therefore loses all accounts; recreate them with `add-account`/`set-quota`, while users/profiles/limits/debug rebuild from the `.lua` files), and `data-import republish` (b3-3) regenerates the three files from the store — the fix for `check`'s `lua-drift`.

### Storage Isolation Security Model
- USB storage mount in `/etc/fstab` uses options: `noauto,nofail,noatime`.
- Filesystem remains unmounted when idle (blocks ransomware / unauthorized file modifications).
- `backup-disk` mounts `/mnt/backup`, writes archive, and unmounts in a `finally` plus SIGINT/SIGTERM/SIGHUP handlers (`core/runtime/signals.ts`) — the bash `trap ... EXIT` parity — guaranteeing unmounting even on execution crashes and signals.
- **Key Isolation**: Server only stores the public key. Private key is kept offline on administrator workstation. Compromise of root on `mini` cannot decrypt existing backups.
- **Restore test**: `restore-test.ts` runs on the Mac (`fnm exec --using=.node-version -- node ~/nxd/commands/system/restore-test.ts …`) against a local backup copy (`.gpg` via gpg prompt, `.age` via `--key`): decrypts into a temp dir, PASS/FAIL-checks every item the §4 runbook and `manual/05-recovery.md` consume, prints no secrets, deletes the temp copy. Checks contents only — a full restore is still untested until the VPS move.

## 4. Disaster Recovery & Node Reconstruction Runbook

To recover from complete hardware failure onto fresh Debian 13 amd64 (`192.168.0.99`):

### 1. Provision Packages
```bash
sudo apt update && sudo apt install -y unbound ufw tlp rsyslog lm-sensors \
  dnsdist wireguard pi-hole pivpn git jq tmux age
```

### 2. Decrypt & Restore Tree
```bash
age -d -i age-private-key.txt infra-backup-YYYY-MM-DD.tgz.age | tar xz
cd files
sudo cp -a etc opt srv usr var /
sudo systemctl daemon-reload
```

Backups taken since roadmap 2(b1) also carry `state/data.sqlite` — the consistent snapshot of the store, at the extracted archive root next to `files/` (`../state/` from inside `files/`). Restore it with `sudo install -m 600 -o root -g root ../state/data.sqlite /var/lib/nxd/data.sqlite` (create `/var/lib/nxd` traverse-only 711 first if needed; backups predating 2b1 (or with a `failed` snapshot) lack the file — `data-import` then rebuilds the store but cannot restore `accounts`: it never reads `accounts.lua`, so all accounts are lost and must be recreated with `add-account`/`set-quota`). Since roadmap 2(b2-1) the restored store is authoritative for `limits`, since 2(b2-2) for `accounts` and since 2(b2-3) for `users`/`profiles` and since 2(b2-4) for `debug_expiries`; roadmap 2b A2's `own_domains` restore with the snapshot too (`own-domains-import apply` resyncs it from gravity.db if needed; since A3 `lists` restores with the snapshot — `lists-import apply` resyncs the catalog and `sudo lists-update` refetches the downloaded files, which are not backed up); rerun `data-import apply` afterwards if the `.lua` files were edited while the store was down — it preserves store accounts, never re-imports `accounts.lua`, but does rebuild `users`/`profiles`/`limits`/`debug` from the `.lua` files: circular but consistent since the store generated them; the restored `debug.lua` is generated output like the other two — the snapshot's `debug_expiries` rows are the source. The CDB bundle (`/var/lib/nxd/bundle/`) is not backed up either: it regenerates itself — `users.cdb`+`config.cdb` on the first store write, `blocklist.cdb` on the next `lists-update`, or all at once with `sudo bundle-build`. NOTE: a restore still needs the Pi-hole teleporter (gravity.db, groups, clients) until C2 removes Pi-hole — the bundle cannot rebuild those.

### 3. Install Node.js
Backups taken after Node was added carry the NodeSource repo in `etc/apt` (list, pin, key), so `sudo apt-get update && sudo apt-get install -y nodejs` installs Node 26 (`node --version` → v26.x). Older backups lack it: copy `server/apt/nodejs.list`, `nodejs.pref` and `nodesource-pub.asc` from the repo clone to `/etc/apt/sources.list.d/`, `/etc/apt/preferences.d/` and `/etc/apt/keyrings/` first and check the key fingerprint `6F71 F525 2828 41EE DAF8 51B4 2F59 B5F9 9B1B E0B4`. Node is needed before `deploy` can run the TS checks (S1b on).

### 4. Restore Pi-hole Teleporter
```bash
sudo pihole-FTL --teleporter /path/to/teleporter-backup.zip
sudo pihole -g
# settings from server/pihole/settings are applied by deploy (action pihole-config)
```

### 5. Rebuild Custom Caddy
```bash
sudo /opt/nxd/commands/system/update-caddy.ts
```

### 6. Enforce Permissions & Reload Services
```bash
sudo chown -R root:_dnsdist /opt/nxd/dns/data
sudo chmod 750 /opt/nxd/dns/data
sudo chmod 640 /opt/nxd/dns/data/*.lua
sudo sync-dnsdist-cert
sudo ufw reload
```

### 7. Health Verification
```bash
check
# Success output: ALL OK
```

---
id: KI-SERVER-05
domain: server
category: cli-and-monitoring
tags: [monitoring, cli, troubleshooting, check, live, details, usage]
related_files:
  - server/links
  - commands/checks/check-all.ts
  - core/checks/check.ts
  - commands/checks/check-details.ts
  - core/checks/details.ts
  - commands/checks/check-ports.ts
  - commands/checks/why.ts
  - core/checks/why.ts
  - commands/checks/inspect.ts
  - core/checks/inspect.ts
  - core/cdb/decide.ts
  - core/cdb/bundle.ts
  - commands/checks/reset-logs.ts
  - commands/system/live.ts
  - core/system/live.ts
  - core/checks/probes.ts
  - core/checks/machine.ts
  - core/checks/gravity.ts
  - core/checks/lists.ts
  - core/checks/iptag.ts
  - core/checks/ports.ts
  - core/checks/status.ts
  - core/checks/since.ts
  - commands/system/commands.ts
  - core/system/commands.ts
  - commands/system/data-import.ts
  - core/store/db.ts
  - core/store/import.ts
  - core/store/render.ts
  - core/store/publish.ts
  - commands/users/usage.ts
  - core/dnsdist/usage.ts
  - commands/users/set-stats.ts
  - core/users/lifecycle.ts
  - commands/users/rate-limit.ts
  - core/dnsdist/limits.ts
  - commands/users/set-quota.ts
  - commands/users/add-account.ts
  - core/accounts/lifecycle.ts
  - commands/users/add-profile.ts
  - core/profiles/lifecycle.ts
  - commands/users/add-user.ts
  - commands/users/del-profile.ts
  - commands/users/del-user.ts
  - commands/users/rotate-doh-path.ts
  - commands/users/rotate-dot-name.ts
  - commands/users/rotate-download-path.ts
  - core/dnsdist/stats.ts
  - commands/checks/debug-user.ts
  - commands/checks/debug-log.ts
  - core/dnsdist/debug.ts
  - commands/system/file-check.ts
  - core/checks/files.ts
  - commands/system/public-page.ts
  - core/system/public-page.ts
  - commands/system/build-public-page.ts
  - core/system/build-public-page.ts
  - commands/system/public-stats.ts
  - core/system/public-stats.ts
  - commands/system/trim-stats.ts
  - commands/system/update-check.ts
  - core/system/update-check.ts
  - commands/system/collect-evidence.mts
  - commands/system/lists-import.ts
  - commands/system/lists-update.ts
  - commands/system/bundle-build.ts
  - core/pihole/lists-import.ts
  - core/system/lists-update.ts
  - core/system/bundle-build.ts
  - commands/system/bundle-compare.ts
  - core/system/bundle-compare.ts
  - core/lists/sources.ts
  - core/lists/blocklist.ts
  - core/cdb/
  - core/users/users-cdb.ts
  - commands/users/who-ecs.ts
  - core/users/ecs.ts
---

# Monitoring, Diagnostics & CLI Reference

Non-intrusive observability utilities symlinked into `/usr/local/bin`. Telemetry inspection is strictly read-only with zero database mutation.

## 1. Observability View Matrix

| Command | Scope | Operational Details |
| --- | --- | --- |
| `check` | System Health | Fast health probe: daemon states, synthetic queries, cert windows, backups, hardware. Header shows two states: `network OK · machine OK`, or `CHECK <flags>` per side (machine flags: `memory`, `swap`, `disk`, `temp`, `load`, `cpu-wait`, `ssd`, `reboot` = `/var/run/reboot-required` exists, shown as `REBOOT needed` on the Uptime row; unattended-upgrades does not reboot by itself). New warnings: `swap` (>100 MB), `cpu-wait` (PSI avg300 >= 10), `ssd` (life <80%, SMART errors, >60°C, or any reallocation/program/erase failure). Rows: Memory + swap, CPU idle + wait, Top, SSD; `Queries` = today's queries and block % from the dnsdist daily stats (`_all`); `Lists` = age of the last gravity run and domain count from gravity.db `info` (`core/checks/gravity.ts`) plus the ` · fetch ok/total` suffix from the `lists` table (`core/checks/lists.ts`, roadmap 2b A3 — ` · N failed`/` · N stale` appended when rows are bad; no store → no suffix), warning `lists` when gravity is older than 12 h, a download failed (`last_error`), a fetched list is over 12 h stale or the table is empty; `Bundle` = the dnsdist-reported loaded bundle version vs the disk's `current` (`v<n>`, or `v<n> · loaded <m> DRIFT`; stage C1 — warns `bundle` on any mismatch or a missing report), `Updates` = newer Caddy / Pi-hole versions from `/var/lib/nxd-updates/status` (written daily 07:15 by `system/update-check.ts`: Caddy via GitHub releases API, Pi-hole via `/etc/pihole/versions`; `check` itself refreshes the snapshot on read when it is missing or older than `/etc/pihole/versions`/the Caddy binary), warnings `update` and `update-check` (not run for 2 days or a part failed); DNS row adds `DNSSEC OK|FAIL` (unbound must SERVFAIL `dnssec-failed.org` and set `ad` for `isc.org`), warning `dnssec`; UPKEEP adds a `Manual` row (age of last manual `backup-infra` from `manual-backup.status`, warning `manual-backup` when >14 d or unrecorded) and a ` · teleporter missing` suffix on the `Backup`/`Manual` rows when that run's status file carries `TELEPORTER=missing` (the archive completed without its teleporter zip; warning `teleporter`, `details` shows the same suffix on its UPKEEP line); SECURITY adds an `Admin log` row (the `rsyslog` daemon state, warning `admin-log` when not `active`). Since b3-3 the user/profile counts, the DoH token and the DoT SNI come from the store's `users.lua` render (`renderedStoreFiles`), and the three generated `data/*.lua` files are verified against the store (`storeFileDiffs`) — a byte mismatch warns `lua-drift` (fix: `sudo data-import republish`); a missing store verifies nothing and degrades to zero counts. `/usr/local/bin/check` runs `check-all.ts`, which self-elevates to root, so `/var/lib/admin-audit/` status files are readable. |
| `details` | Diagnostic Detail | Compact deep view: DoH speed/errors/top IPs, DoT, DNS block rate, VPN last handshake, non-DoH traffic (top 3 paths/IPs), security + upkeep on one line each (expanded only on problems), MACHINE (top memory users, CPU/memory/IO pressure, SSD wear and errors, largest dirs, temp and throttling). Rewritten layout with `row()` helper; label width (`LW`) set per section for phone-width fit (~48 columns). |
| `usage [days]` | Multi-Tenant Metering | Query counts and block % per account and profile from dnsdist daily sums (`core/dnsdist/stats.ts`); default today, `usage N` = last N days (header adds `(data from <date>)` when the stats start later, `(no data)` when none); `TOTAL` = `_all` (incl. stats-off users and deleted profiles). LAN/VPN clients query dnsdist :53 since C1 and count under their `BINDS` profile. |
| `why <user> <profile> <domain>` | Troubleshooting | Explains a profile's answer without query history (`core/checks/why.ts`): the bundle decision — the profile's `users.cdb` record (categories, own allow/deny rules) plus the `blocklist.cdb` match through `core/cdb/decide.ts` (the same semantics dnsdist's Lua port enforces since C1 — a `reason`/`answer` disagreement now means a bug, not drift); live answer via the profile's DoT name (`dig +tls +tls-hostname`, full chain incl. SafeSearch and limits; counts in the profile's daily stats); SafeSearch = kids profile and answer IP in `data/safesearch.lua`. Rows: `categories` (the profile's list set), `lists` (categories containing the name that are in the profile's set), `reason` = own allow → own deny → blocklist → allowed (or `SafeSearch`/`no address`). Never prints DoH paths or DoT names. |
| `inspect <user> [profile]` | Troubleshooting | Prints the user's `users.cdb` records — the per-profile data dnsdist will enforce (`core/checks/inspect.ts` + `core/cdb/decide.ts` `userRecordFor`): categories, own rules, account, user/account qps limits, debug expiry, stats flag, profile number; every profile of the user, or only the named one. A profile missing from the bundle shows `record · missing` — drift is data here, not an error. Never prints DoH paths or DoT names. |
| `debug-user <user> [min\|off]`, `debug-log <user>` | Troubleshooting | User-started, time-limited query log (default 15, max 60 min): `data/debug.lua` (`["<user>"] = <expiry epoch>`, root:_dnsdist 640, kept for rollback — dnsdist reads the `dbg/<user>` key from `config.cdb` since C1); dnsdist `dbgWrite` writes `HH:MM:SS profile TYPE name result` (`ok`, `blocked`, `safesearch`, `refused (limit)`) to `/run/nxd-debug/<user>.log` (tmpfs, `_dnsdist` 0750), max 5000 lines, closes and deletes it on expiry; `off` deletes it at once. Refused for `nxd_public` (shared public profiles). Only exception to "query names are not stored". |
| `set-stats <user> on\|off` | Privacy | Toggles `stats=false` on the user's profile rows (store `stats_off` since b2-3, rendered into `users.lua`); `off` also removes the user's rows from past daily files. |
| `live [sec]` | Real-Time Stream | Streaming multiplexer: live DNS queries, firewall packet drops, rate limit triggers, sudo invocations. |
| `check-ports` | Firewall Drops | UFW-blocked connections in the check window (kernel `UFW BLOCK` journal lines, local subnets and expected ports filtered — the same list `check`/`details` read via `core/checks/ports.ts`). |

## 2. Alarm Flag Matrix (`check`)

| Alarm Flag | Trigger Condition | Immediate Remediation Action |
| --- | --- | --- |
| `services` | Core service down (`caddy`, `dnsdist`, `pihole-FTL`, `unbound`). | `systemctl status <service>` and `journalctl -u <service> -n 50`. |
| `doh-test` | Synthetic loopback DoH probe via Caddy failed. | Inspect Caddy h2c upstream and PROXY v2 transmission. |
| `dot-test` | Synthetic loopback DoT probe (:853) failed. | Check dnsdist TLS listener (`127.0.0.1:8853`) and cert read permissions. |
| `adblock` | Test ad domain `doubleclick.net` failed to block. | `sudo lists-update` rebuilds the blocklist the bundle serves; `check` → `Bundle` shows whether dnsdist loaded it. |
| `bundle` | dnsdist's loaded bundle version (`/run/dnsdist/bundle.version`) is missing or differs from the disk's `current` (stage C1). | `sudo bundle-build` if `current` is stale; otherwise `sudo systemctl restart dnsdist` then re-check — the maintenance sweep reloads within ~1 s of a publish. |
| `lists` | Gravity age (from the Pi-hole `info` row — ages while FTL is stopped, expected until C2), a `lists-update` download failed (`last_error`), a fetched list is over 12 h stale, or the `lists` table is empty (roadmap 2b A3; `check`/`details` `Lists` row shows the fetch counts). | `sudo lists-update` and inspect the `fail` lines for fetch problems. |
| `dns-test` | Test DNS query failed | `systemctl status dnsdist` (it owns `:53` now); `journalctl -u dnsdist -n 50`. |
| `cert` | Caddy Let's Encrypt certificate < 30 days to expiry. | Check Caddy ACME log and `/etc/caddy/ovh.env` credentials. |
| `dot-cert` | Synchronized DoT certificate in dnsdist < 21 days to expiry.| Run `sudo sync-dnsdist-cert` to replicate certs. |
| `ovh-dyn` | DynHost update log > 15 min old or HTTP failure. | Verify WAN network and check `/var/log/ovh-dyn.log`. |
| `backup` | Most recent USB backup archive > 36 hours old. | Verify USB media connection and run `sudo backup-disk`. |
| `manual-backup` | Last manual `backup-infra` run > 14 days old or never recorded (`/var/lib/admin-audit/manual-backup.status`). | Run `sudo backup-infra`, then fetch the `.gpg` to the Mac per the recovery manual. |
| `teleporter` | The last backup completed but its Pi-hole teleporter zip is missing (`TELEPORTER=missing` in `backup.status`/`manual-backup.status`). | Check `sudo pihole-FTL --teleporter` on the server; until it works, export the zip from the Pi-hole web UI for the recovery archive. |
| `admin-log` | `rsyslog` is not active (`systemctl is-active rsyslog` on the `Admin log` row). | `sudo systemctl restart rsyslog`; if it keeps failing check `journalctl -u rsyslog`. |
| `files` | Monitored system file modified outside `deploy` (the store-generated `data/*.lua` left the watch set in b3-3 — see `lua-drift`). | Review `/var/lib/admin-audit/files.log`; accept via `sudo file-check accept`. |
| `lua-drift` | A store-generated `data/*.lua` file differs from what the database renders (`check` verifies byte-for-byte since b3-3). | Regenerate from the database: `sudo data-import republish`; investigate how the file changed first. |
| `dnsdist-out` | `_dnsdist` triggered ufw outbound network drop. | Inspect Lua scripts for malicious external network requests. |
| `profile-old` | Rendered `.mobileconfig` files in `/srv/profile` > 9 days old. | Re-render profiles: `sudo update-all-profiles`. |
| `caddy-requests` | Excessive non-DoH HTTP requests (> 500 in 24h). | Check scanner probing via `details`; tune ufw rate limiting. |
| `dropped` | Firewall dropped > 50 connections in the check window (`core/checks/ports.ts` line count). | Review the drops via `check-ports`, `live` or `details`. |
| `listening` | Unexpected listening port (not in `EXPECTED` list in `core/checks/probes.ts`). | `sudo ss -tulnp` to identify the process; add to `EXPECTED` only if intended. |
| `memory` / `swap` | Available RAM < 200 MB, or swap use > 100 MB. | `details` MACHINE → Top shows the largest memory users. |
| `disk` | Available root disk < 3 GB. | `details` MACHINE → Disk shows largest dirs; `sudo apt clean`. |
| `temp` / `load` | CPU > 80 °C, or 15-minute load average ≥ 1.0. | Check cooling; `details` MACHINE → Temp (throttle count). |
| `cpu-wait` | Processes waited for CPU > 10 % (5-minute PSI average, `/proc/pressure/cpu`). | `details` MACHINE → Pressure and Top; `htop`. |
| `ssd` | SMART not PASSED, life < 80 %, SSD > 60 °C, or any reallocation / program / erase failure. | `details` MACHINE → SSD rows; `sudo smartctl -a /dev/sda`; plan replacement and verify backups. |

## 3. Triage Decision Matrix

| Observable Symptom | Probable Failure Layer | Verification Command |
| --- | --- | --- |
| DoH and DoT fail; `.mobileconfig` downloads fail. | **Caddy** | `systemctl status caddy` |
| DoH returns 502; DoT TCP connects but drops immediately. | **dnsdist** | `systemctl status dnsdist` |
| DNS queries time out; LAN clients completely down. | **dnsdist** (owns :53 for LAN/VPN/loopback since C1) | `systemctl status dnsdist` |
| Cached records resolve; all new uncached queries return `SERVFAIL`. | **unbound** | `systemctl status unbound` |
| External DoH/DoT fails; local LAN DNS works normally. | **DynHost WAN IP** | Inspect `/var/log/ovh-dyn.log` & check `check`. |
| TLS handshake rejected by client devices. | **Certificates** | Run `check` and `sync-dnsdist-cert`. |
| Page loads stall intermittently on heavy asset websites. | **Rate Limits** | Inspect `live` and `cat /run/dnsdist/ratelimit.stats`. |
| Single device fails while all other devices succeed. | **Profile Token** | Verify profile via `show-profile <user> <profile>`. |

### Suspected Break-In: Evidence Collection

`collect-evidence.mts` is a **Mac-side** tool (deployed via the `commands/` dir entry but never run from the server — the repo copy on the Mac is the one run): an intruder may have altered the server's copy, so always run the repo copy from the workstation.

```bash
scp commands/system/collect-evidence.mts <user>@<server>:/tmp/
ssh -t <user>@<server> sudo node /tmp/collect-evidence.mts   # writes /dev/shm/evidence-<host>-<ts>.tgz + .sha256 (600)
rsync -av '<user>@<server>:/dev/shm/evidence-*' ~/nxd-evidence/ && shasum -a 256 -c …
ssh <user>@<server> 'rm /dev/shm/evidence-* /tmp/collect-evidence.mts'
```

Collects volatile state first (who/last/ps/ss/ufw/iptables/nft), `dpkg --verify`, files changed ≤ 7 days, SUID/SGID files, journal (3 d), and copies of `/var/log`, `/etc`, `/opt/nxd`, ssh dirs into `state/` + `files/` with `MANIFEST.sha256`. INVARIANT: package contains secrets (`/etc`, Pi-hole data) — keep encrypted, never share. Full procedure: owner manual "Epäilty murto".

### Diagnostic One-Liners
```bash
# Validate daemon configuration syntax
sudo -u _dnsdist dnsdist --check-config -C /etc/dnsdist/dnsdist.conf
sudo sh -c 'set -a; . /opt/nxd/dns/config.env; caddy validate --config /etc/caddy/Caddyfile'

# Test profile group filtering directly via synthetic ECS
dig +short +subnet=10.200.1.1/32 @127.0.0.1 doubleclick.net   # Expects 0.0.0.0

# Test recursive DNSSEC validation directly against unbound
dig sigok.verteiltesysteme.net @127.0.0.1 -p 5335 +dnssec     # Expects NOERROR + 'ad' flag
dig dnssec-failed.org @127.0.0.1 -p 5335                      # Expects SERVFAIL
```

## 4. CLI Command Dictionary

All scripts elevate via `sudo` automatically when privileged access is required.

### Account Commands
- `add-account <email> [id]`: Provision account (generates random alphanumeric ID if omitted).
- `show-accounts`: Display all accounts, active quotas, profile counts, and limits.
- `show-account <account>`: Detailed summary of specific account and associated users.
- `set-quota <account> <users> <profiles>`: Update maximum allowable user and profile quotas.
- `del-account <account>`: Delete account (strictly blocked if member users still exist).

Account commands read and write the `accounts` table in `/var/lib/nxd/data.sqlite` since roadmap 2(b2-2) (`accounts.lua` is retired): each write is one `writeStore` transaction with a single audit line — `add-account <id>` (the shared 150 qps `@id` limit commits in the same transaction and republishes `limits.lua`), `set-quota <acct> <mu> <mp>` (publishes nothing), `del-account <acct>` (row + `@acct` limit in one transaction, republishes `limits.lua`).

### User Commands
- `add-user <account> <name> [qps]`: Provision user under account (auto-creates the `default` profile only; `add-profile` adds the rest).
- `show-users`: List all users with assigned virtual ECS IP blocks.
- `show-user <user>`: Inspect specific user, member profiles, and active QPS caps.
- `del-user <account_user>`: Delete user, purging profiles, limits, and Pi-hole client records.
- `who-ecs <ip>[/32]`: Look up the account, user, profile and Pi-hole groups owning a virtual ECS address (e.g. one seen in Pi-hole). Accepts the `/32` form printed by `show-users`. Read-only.

### Profile Commands
- `add-profile <user> [profile_name] [account]`: Provision profile (`default`, `ads`, `security`, `kids`, `none`); `[account]` is required only when the user has no existing row to derive it from.
- `del-profile <user> <profile_name>`: Remove profile (no last-profile guard — a user can end with zero profiles). Refuses when the deployed `dnsdist.conf` binds the profile's `u/<user>/<profile>` alias — `profile <user>/<profile> is bound in dnsdist.conf` (stage C1, the MAC-client guard's replacement; unbind in the conf first).
- `show-profile <user> <profile_name>`: Print endpoints (iOS mobileconfig URL, Android DoT FQDN, DoH URL).
- `rotate-doh-path <user> <profile_name>`: Generate new random DoH token (invalidates existing client setup).
- `rotate-dot-name <user> <profile_name>`: Generate new random DoT token.
- `rotate-download-path <user> <profile_name>`: Generate new random iOS mobileconfig download URL.
- `update-profile <user> <profile_name>`: Re-render Apple `.mobileconfig` file for profile.
- `update-all-profiles`: Re-render all system iOS `.mobileconfig` files.
- `sync-pihole-clients`: Reconcile Pi-hole `gravity.db` client records with the store's `profiles` table (`/var/lib/nxd/data.sqlite`; was `data/users.lua` until b3-2); exits non-zero and prints `N of M clients failed` when some rows fail (a failed `pihole reloadlists` keeps its own exit code).

User/profile writes go to the `users`/`profiles` tables in `/var/lib/nxd/data.sqlite` since roadmap 2(b2-3) (`users.lua` is generated from them; the users/profiles-domain readers moved to the store in b3-1, the remaining row readers in b3-2, and the last — `check`/`details`/`live` — in b3-3): each write is one `writeStore` transaction republishing only `users.lua` with a single audit line — `add-profile <usr> <prof>` (a post-commit failure compensates with a second transaction and a `… rollback` audit line), `del-profile <usr> <prof>`, `rotate-doh-path|rotate-dot-name|rotate-download-path <usr> <prof>` (a secret that already changed fails `conflict` instead of silently matching nothing), `set-stats <usr> on|off`. `add-user`/`del-user` produce these same per-profile lines — `del-user` stays one transaction per profile and can still stop partway.

### Own-Domain Commands
- `allow-domain <user> <profile|all> <domain>` | `@<account> <domain>`: Allow an exact name or `*.name` (regex `(\.|^)name$`) for the target's Pi-hole groups; kids/security profile allows ask `(y/n)`.
- `deny-domain <user> <profile|all> <domain>` | `@<account> <domain>`: Same syntax, deny rule — never prompts.
- `del-domain <user> <profile|all> <domain>` | `@<account> <domain>`: Remove the rule (both actions of the name+kind).
- `show-domains <user>`: List every own rule affecting a user — user, each profile, account levels; reads Pi-hole `gravity.db` (still Pi-hole's mirror — `own_domains` is the live copy since C1).

Since roadmap 2b A2 the three write commands dual-write: after the Pi-hole `gravity.db` transaction and `pihole reloadlists` succeed, the same rule lands in the `own_domains` table via `writeStore` (audit `own-domain allow|deny|del <level> <target> <name>`; `files: []` — no generated file to publish). A Pi-hole failure leaves the store untouched; a store failure exits non-zero and `own-domains-import apply` resyncs. `del-profile`/`del-user`/`del-account` drop the level's rows too (audit `own-domain drop <level> <target>`).

### Rate Limiting Commands
- `rate-limit`: Display active limits table for client IPs, users, and accounts.
- `rate-limit <user> <qps>`: Set per-profile QPS cap for user (0 = unlimited).
- `rate-limit @<account> <qps>`: Set pooled QPS cap for account (0 = unlimited).
- `rate-limit ip <qps>`: Set global per-client-IP QPS cap.

Read mode reads the `limits` table since roadmap 2(b3-1) (was the generated `limits.lua`); write mode goes to the SQLite store since roadmap 2(b2-1): one `BEGIN IMMEDIATE` transaction, then `limits.lua` is republished (dnsdist sees no difference) and a `rate-limit <target> <qps>` line lands in `/var/lib/admin-audit/data.log`; a publish failure after the commit leaves the database ahead of the file until the next write. `ip` still restarts dnsdist; `0` removes a user/account limit but keeps an explicit `ip 0`.

### Operations & Maintenance Commands
- `deploy [status | dry-run | <commit>]`: Sync Git repository to server with automatic rollback safety. Dir manifest entries mirror the repo tree — files that left the repo are deleted on the server (each backed up under `/var/lib/nxd-deploy/prev` first) — and stale `/usr/local/{bin,sbin}` symlinks pointing into `/opt/nxd/` but missing from `server/links` are removed; every pending removal prints before the `(y/n)` prompt.
- `file-check [accept]`: Inspect file checksum drifts; accept current state as clean baseline. The three store-generated `data/*.lua` files are excluded from the watch set since b3-3 (`snapshot()`'s `! -path` exclusions in `core/checks/files.ts`; `safesearch.lua` is cron-generated and stays watched) — `check`'s `lua-drift` verifies them against the store instead.
- `sync-dnsdist-cert`: Replicate Let's Encrypt wildcard certificate to dnsdist and restart daemon.
- `update-caddy [--build-only]`: Rebuild Caddy with `ovh` and `layer4` plugins via `xcaddy`.
- `build-public-page [user]`: Compile static landing page HTML from template (cards and tabs in the script, layout in `public-page.template.html`); updates the live page when it is on; file errors exit non-zero (tolerated before — a failed write could still print the `built` line).
- `public-page on | off`: Publish or disable public landing page at `/srv/public-root`; file errors exit non-zero (tolerated before — a failed copy or `rm` could still print the success line).
- `backup-disk`: Execute asymmetric `age` encrypted backup to USB drive.
- `backup-infra`: Generate symmetric `gpg` encrypted backup archive to home directory; a manual run records `TS=` in `/var/lib/admin-audit/manual-backup.status` (the `auto` path used by `backup-disk` does not). A failed teleporter export no longer hides: the archive is still written but the run exits 1 after a `teleporter failed: export it from the web UI` stderr warning — `auto` also prints a `teleporter: missing` stdout marker that `backup-disk` records as `TELEPORTER=missing` in `backup.status`, a manual run records it in `manual-backup.status`. The archive's `state/` also carries `data.sqlite`, a consistent snapshot of `/var/lib/nxd/data.sqlite` (mode 600; `data-db.txt` records `snapshot`/`absent`/`failed` — a failed snapshot never fails the backup).
- `reset-logs`: Reset the `check`/`details` reporting-window counters (writes the epoch to `/etc/check-reset`); logs are not deleted.
- `commands`: List all available administrative CLI commands.
- `data-import [apply|republish]`: Import the three Lua data files (`users.lua`, `limits.lua`, `debug.lua`) into the SQLite store `/var/lib/nxd/data.sqlite` and regenerate the three dnsdist files. Accounts come from the store itself — `data-import` never reads `accounts.lua` (retired in roadmap 2 b2-2) and `apply` preserves store-only account rows; `users`/`profiles`/`limits`/`debug` rebuild from the `.lua` files (since b2-3 `users.lua` is itself generated — the round-trip is circular but consistent). No args = dry run: parses strictly, renders in memory and reports `identical`/`different` per file plus the account count — writes nothing. `apply` writes the database (root-only, mode 600) in one transaction, appends `data-import apply` to `/var/lib/admin-audit/data.log`, and replaces only the files whose bytes changed (existing files keep owner/mode; missing files are created 640 root:_dnsdist). Every generated file is validated by strict re-parse + record compare before anything is written; a non-canonical file stops the import naming the line. `republish` (b3-3) goes the other way — the store regenerates the three files via `publishStoreFiles` (`identical`/`written`/`created` per file) with a `data-import republish` audit line; it never parses the `.lua` files, so it fixes a `lua-drift` file even when its text no longer imports. A4/C1: `republish` also refreshes `users.cdb` + `config.cdb` in the bundle (prints `users.cdb: <n> keys`, `config.cdb: <n> keys`, `bundle: v<n>`). A missing store errors (`data store missing`) instead of creating an empty database, and an existing-but-empty store refuses (`data store is empty`) when a file still holds content it cannot reproduce — a missing file or one already holding the empty render loses nothing.
- `own-domains-import [apply]`: Rebuild the `own_domains` table from Pi-hole `gravity.db` (roadmap 2b A2). No args = dry run: classifies every `domainlist` row by its group links and prints the report — row counts per level, the service rules with their comments and current Pi-hole groups, `skipped`/`notes` counters — writing nothing. `apply` replaces `own_domains` in one `writeStore` transaction (audit `own-domains-import apply`, `files: []`) and prints `database: <path>`. Own groups (`p_`/`ua_`/`ud_`/`aa_`/`ad_`) map to profile/user/account rows; any non-own link also emits one `service` row (admin rules flatten service-wide, comment kept as the reason); `action`/`kind` come from `domainlist.type`; disabled/invalid/non-canonical/ungrouped rows are counted, not imported. Safe to re-run.
- `lists-import [apply]`: Rebuild the `lists` table from Pi-hole `gravity.db` `adlist` joined to the repo catalog `LIST_SOURCES` (`core/lists/sources.ts`, roadmap 2b A3). No args = dry run: one line per enabled adlist url showing its proposed category and current Pi-hole groups, plus `skipped`/`not in catalog`/`not in adlist` counters — writing nothing. `apply` replaces `lists` in one `writeStore` transaction (audit `lists-import apply`, `files: []`) and prints `database: <path>`; a re-apply resets the fetch status columns. A new blocklist goes into `LIST_SOURCES` + `lists-import apply`, not only the Pi-hole UI.
- `lists-update`: Download every `lists` row to `/var/lib/nxd/lists/<sha256(url)[:16]>.txt` (cron 4×/day at :50; `core/system/lists-update.ts`). `file://` urls read the deployed file under `/opt/nxd/dns/lists/` only; other urls fetch with a 120 s timeout. Prints `ok <names> <url>` / `fail <reason> <url>` per list and `lists: <ok>/<total> ok`; exit 1 when any failed or the table is empty. A fetch error, a fetched list with zero name-shaped lines (an empty `file://` list is legitimate — the repo owns it) or a >50 % shrink keeps the last good file and sets `last_error`; success rewrites the file atomically (only on change), stamps `last_ok`/`name_count` and clears `last_error`. Orphan `*.txt` files whose url left the table are deleted. Since A4 a non-empty run also rebuilds `blocklist.cdb` and appends `blocklist.cdb: <names> names (<files> files, <missing> missing, <skipped> skipped)` + `bundle: v<n>|unchanged` lines (the `writeStore` inside already refreshed `users.cdb`+`config.cdb` into its own version).
- `bundle-build` (roadmap 2b A4 + stage C1): rebuild all three CDBs and publish the next bundle version by hand — `blocklist.cdb` from the downloaded lists, `users.cdb` and `config.cdb` from the store — under `/var/lib/nxd/bundle/v<n>/` with the `current` symlink flipped atomically (sha256-verified MANIFEST, CDB read-back verification before flip, newest 3 kept, unchanged inputs → no new version). Prints `blocklist.cdb: <n> names (<f> files, <m> missing, <s> skipped)`, `users.cdb: <n> keys`, `config.cdb: <n> keys`, `bundle: v<n>` or `bundle: unchanged`; a missing store is refused (`data store missing`). The cron `lists-update` and every store write already keep it fresh; this is the manual/DR path. `why`/`inspect` read it through `currentCdb` and dnsdist serves from it since C1.
- `bundle-compare [names-per-list]` (roadmap 2b compare gate): the pre-stage-C acceptance check — Pi-hole's actual answers vs the bundle decision on a sample. Default 150 names per `lists` row (deterministic stride), every `own_domains` name added; each name probed as `<name>` and `nxdcmp.<name>`. Pi-hole side = real `dig @127.0.0.1:53 +subnet=<profile ecs>/32` (matches the dnsdist ECS path; 32 in flight, one-probe preflight refuses a dead Pi-hole); CDB side = `userRecordFor`+`domainDecision` on the live `current` bundle — only for profiles dnsdist would register (valid ECS + `path`/`sni`; others counted `refused`), missing `users.cdb` records counted and skipped. Prints a header block (`bundle:` version, `lists:` rows with per-list sampled/missing counts, `names:` breakdown, `profiles:` with one ECS/Pi-hole-groups line each), the `pairs:`/`blocked:`/`allowed:`/`differ:`/`errors:`/`drift:` totals, every `differ` line plus up to 50 `drift` and 50 `error` example lines each (errors add a `… and N more errors` remainder when capped); read-only, no store/bundle writes. Exit 1 on any differ, error, drift finding, missing list file, or missing record — a finding to explain or fix before stage C, not a tool bug. `lists`/`own_domains` row-set drift vs `gravity.db` is reported separately (`drift` lines).

## Daily query stats

- dnsdist counts every forwarded/blocked query per profile (`user/profile`) and for the whole service (`_all`); blocked = A `0.0.0.0` or AAAA `::` (the Pi-hole-`NULL` shape dnsdist spoofs/forges since C1), read with `dr:getContent()` + `newDNSPacketOverlay`.
- Written every 60 s and at midnight to `/var/lib/nxd-stats/YYYY-MM-DD.stats` (`<key> <queries> <blocked>`); today's file is reloaded on restart. SafeSearch spoofs and refused queries are not counted. No names, times or IPs.
- `stats=false` users count only into `_all`; rows of removed or stats-off users are dropped from today's file on the next write and from past files by `stats_drop` (`del-profile`, `set-stats off`).
- Profiles a `dnsdist.conf` `BINDS` entry serves (KI-SERVER-01 §5 — e.g. the TV box's `/32`) are protected by `checkProfileBind`: `del-profile`/`del-user` refuse while the bind text is in the deployed conf.
- Retention (`trim-stats.ts`, cron 00:20): per-profile rows 90 days; `_all` is kept (anonymous, one line per day).
- Pi-hole runs at `misc.privacylevel 3` with `dns.queryLogging false`, so these files are the only query counts; `details` DNS line shows today's `_all`.
- Public page: `public-stats.ts` (cron every minute) writes `{"updated":"HH:MM","from":"YYYY-MM-DD","p":[{"q","b"}×4]}` (today, 7 days, 30 days, all time; `from` = first day with stats) from `_all` to `/run/nxd-public/stats.json` only while the page is on; the page shows the four periods in a 2×2 grid with block % and a bar. INVARIANT: service totals only, never per user or profile.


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
  - core/checks/domain.ts
  - commands/checks/inspect.ts
  - core/checks/profile.ts
  - core/cdb/decide.ts
  - core/cdb/bundle.ts
  - core/lists/provenance.ts
  - commands/checks/reset-logs.ts
  - commands/checks/scan-discover.ts
  - commands/checks/scan-domain.ts
  - commands/checks/scan-queue.ts
  - commands/checks/scan-reports.ts
  - commands/checks/scan-worker.ts
  - core/scamwatch/discovery.ts
  - core/scamwatch/verdicts.ts
  - core/scamwatch/scanner.ts
  - core/scamwatch/intake.ts
  - core/scamwatch/queue.ts
  - core/scamwatch/submit.ts
  - core/scamwatch/worker.ts
  - core/scamwatch/status.ts
  - core/scamwatch/reports.ts
  - commands/system/live.ts
  - core/system/events.ts
  - core/checks/probes.ts
  - core/checks/machine.ts
  - core/checks/lists.ts
  - core/checks/iptag.ts
  - core/checks/ports.ts
  - core/checks/status.ts
  - core/checks/since.ts
  - commands/system/commands.ts
  - core/system/command-list.ts
  - commands/api/api-ctl.ts
  - api/server/ctl.ts
  - api/routes/reportRoutes.ts
  - core/store/db.ts
  - core/store/entities.ts
  - core/store/catalog.ts
  - core/store/publish.ts
  - commands/users/usage.ts
  - core/dnsdist/usage.ts
  - commands/users/set-stats.ts
  - commands/users/set-threats.ts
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
  - commands/users/rotate-sni.ts
  - commands/users/rotate-download-path.ts
  - core/dnsdist/stats.ts
  - commands/checks/debug-user.ts
  - commands/checks/debug-log.ts
  - core/dnsdist/debug.ts
  - commands/system/file-check.ts
  - commands/system/wg-psk.ts
  - core/system/wireguard.ts
  - core/checks/files.ts
  - commands/system/public-page.ts
  - core/system/status-page.ts
  - commands/system/build-public-page.ts
  - core/system/status-page.ts
  - commands/system/public-stats.ts
  - core/system/status-stats.ts
  - commands/system/trim-stats.ts
  - commands/system/update-check.ts
  - core/system/updates.ts
  - commands/system/collect-evidence.mts
  - commands/system/lists-update.ts
  - commands/system/safesearch-update.ts
  - core/system/jobs.ts
  - commands/system/bundle-build.ts
  - core/lists/fetch.ts
  - core/store/publish.ts
  - core/lists/sources.ts
  - core/lists/blocklist.ts
  - core/lists/whitelist.ts
  - core/cdb/
  - core/users/users-cdb.ts
---

# Monitoring, Diagnostics & CLI Reference

Non-intrusive observability utilities symlinked into `/usr/local/bin`. Telemetry inspection is strictly read-only with zero database mutation.

## 1. Observability View Matrix

| Command | Scope | Operational Details |
| --- | --- | --- |
| `check` | System Health | Fast health probe: daemon states, synthetic queries, cert windows, backups, hardware. Header shows two states: `network OK · machine OK`, or `CHECK <flags>` per side (machine flags: `memory`, `swap`, `disk`, `temp`, `load`, `cpu-wait`, `ssd`, `reboot` = `/var/run/reboot-required` exists, shown as `REBOOT needed` on the Uptime row; unattended-upgrades does not reboot by itself). New warnings: `swap` (>100 MB), `cpu-wait` (PSI avg300 >= 10), `ssd` (life <80%, SMART errors, >60°C, or any reallocation/program/erase failure). Rows: Memory + swap, CPU idle + wait, Top, SSD; `Queries` = today's queries and block % from the dnsdist daily stats (`_all`); `Lists` = the whole row from the `lists` table (`core/checks/lists.ts` `listsStatus` + `core/pure/format.ts` `listsRowText` — `<h>h ago|unknown · <m>M domains · fetch ok/total` where `<m>M domains` is the live `current/blocklist.cdb`'s unique record count via `cdbRecordCount`, dropped when the file is missing — not the per-list `name_count` sum; ` · N failed`/` · N stale` appended when rows are bad; a missing store renders `unknown`), warning `lists` when a download failed (`last_error`), a fetched list is over 12 h stale or the table is empty; `Bundle` = the dnsdist-reported loaded bundle version vs the disk's `current` (`v<n>`, or `v<n> · loaded <m> DRIFT`; stage C1 — warns `bundle` on any mismatch or a missing report), `Updates` = the newer Caddy version from `/var/lib/nxd-updates/status` (written daily 07:15 by `system/update-check.ts`: Caddy via GitHub releases API; `check` itself refreshes the snapshot on read when it is missing or older than the Caddy binary), warnings `update` and `update-check` (not run for 2 days or a part failed); DNS row adds `DNSSEC OK|FAIL` (unbound must SERVFAIL `dnssec-failed.org` and set `ad` for `isc.org`), warning `dnssec`; `Resolver` = the upstream state dnsdist reports via `/run/dnsdist/upstream` (`unbound`, `FALLBACK dns4eu`, `DOWN`, `unknown` when the file is missing; ` · fallback down` suffix when the fallback itself is unreachable), warnings `fallback` (unbound does not answer — traffic takes the fallback path; `Resolver` shows `DOWN` when dns4eu is down too) and `fallback-down` (the fallback unreachable, fires even while unbound serves); `DoH` = `<n> req · last <m>min ago` DoH queries in the check window, summed from the per-minute counts dnsdist `maintenance()` dumps to `/run/dnsdist/doh` (`0 req · last never` when empty); `Jobs` — last UPKEEP row — is `OK`, or `<state> <name>` groups per non-ok entry (`fail|stale|never <name>`, e.g. `fail lists-update · stale trim-stats`), read from the `/var/lib/admin-audit/jobs/<name>` files `runJob` writes (`core/system/jobs.ts`); a derived `bundle` entry turns current-vs-loaded drift into `fail bundle`; any non-ok entry pushes warn `jobs` on the network half. SECURITY adds an `Admin log` row (the `rsyslog` daemon state, warning `admin-log` when not `active`). Since C2-2 the user/profile counts and the profile SNI (the DoH/DoT credential since roadmap 4f — the probes take it from the same rows) come straight from the `profiles` store rows (the generated `data/*.lua` pipeline and the `lua-drift` verify it fed are deleted); a missing store degrades to zero counts. `/usr/local/bin/check` runs `check-all.ts`, which self-elevates to root, so `/var/lib/admin-audit/` status files are readable. |
| `details` | Diagnostic Detail | Compact deep view: DoT, DNS block rate, VPN last handshake, WEB traffic (every Caddy access-log line — top paths/IPs/statuses; the DoH section is gone since roadmap 4f left DoH out of the log), security + upkeep on one line each (expanded only on problems), MACHINE (top memory users, CPU/memory/IO pressure, SSD wear and errors, largest dirs, temp and throttling). Rewritten layout with the shared `rowWriter` helper; label width set per section for phone-width fit (~48 columns). |
| `usage [days]` | Multi-Tenant Metering | Query counts and block % per account and profile from dnsdist daily sums (`core/dnsdist/stats.ts`); default today, `usage N` = last N days, bound 1-3660 (`days must be a number, 1-3660` — `_all` rows outlive the 90-day trim, so the cap stays generous); (header adds `(data from <date>)` when the stats start later, `(no data)` when none); `TOTAL` = `_all` (incl. stats-off users and deleted profiles); a `LIMITS` block follows — `LIMITS · none`, or `LIMITS · <N> refused` + one row per `/run/dnsdist/ratelimit.stats` counter key (`per-IP limit` for `ip`). LAN/VPN clients query dnsdist :53 since C1 and count under their `BINDS` profile. |
| `why <account> <user> <profile> <domain>` | Troubleshooting | Explains a profile's answer without query history (`core/checks/domain.ts`): the bundle decision — the profile's `users.cdb` record (categories, own allow/deny rules) plus the `blocklist.cdb` match through `core/cdb/decide.ts` (the same semantics dnsdist's Lua port enforces since C1 — a `reason`/`answer` disagreement now means a bug, not drift); live answer via the profile's DoT name (in-process `node:tls` query `dotQuery` in `core/dnsdist/dot.ts` — the `dig` child is gone since S3, so the credential never reaches a process argv — full chain incl. SafeSearch and limits; counts in the profile's daily stats); SafeSearch = kids profile and answer IP in the store's `safesearch` table. Rows: `categories` (the profile's list set), `lists` (categories containing the name that are in the profile's set), `list urls` (`-` or the count of matching source lists, then one indented `<category> · <url>` line per hit — `listSourceHits` in `core/lists/provenance.ts` scans the currently downloaded list files for the profile-relevant matched categories with the same exact/and-below rules the blocklist uses; no scan at all without a profile-relevant blocklist match, scan-entry-only blocks and missing/unreadable files yield `-` or fewer hits, and during an in-progress or failed `lists-update` the files can differ from the decision bundle — best-effort evidence, no caching, a hit reads the list files when `why` runs), `reason` = own allow → own deny → blocklist → allowed (or `SafeSearch`/`no address`). Never prints DoH paths or DoT names. |
| `inspect <account> <user> [profile]` | Troubleshooting | Prints the user's `users.cdb` records — the per-profile data dnsdist will enforce (`core/checks/profile.ts` + `core/cdb/decide.ts` `userRecordFor`): categories, own rules (the record's rules minus the nxd-whitelist names — a user allow identical to a whitelist name+kind shows only under `whitelist`), account, user/account qps limits, debug expiry, stats and threat-log flags; every profile of the user, or only the named one, then a `whitelist · N` block listing the `nxd-whitelist.txt` names in file order. A profile missing from the bundle shows `record · missing` — drift is data here, not an error. Never prints DoH paths or DoT names. |
| `debug-user <account> <user> [min\|off]`, `debug-log <account> <user>` | Troubleshooting | User-started, time-limited query log (default 15, max 60 min): the `debug_expiries` table row (`data/debug.lua` deleted C2-2 — dnsdist reads the `dbg/<acct>/<user>` key from `config.cdb` since C1); dnsdist `debugLog` writes `HH:MM:SS profile TYPE name result` (`ok`, `blocked`, `safesearch`, `refused (limit)`) to `/run/nxd-debug/<acct>-<user>.log` (the `acct/user` key with `/` swapped for `-`; tmpfs, `_dnsdist` 0750), max 5000 lines, closes and deletes it on expiry; `off` deletes it at once. On a tty `debug-log` colors each tailed line by its result — `ok` green, `blocked (…)` red, `safesearch` yellow, `refused (limit)` magenta; non-tty/piped output stays plain. Refused for the `(nxd, public)` user (shared public profiles). The only full-query exception to "query names are not stored" — threat-hit blocks also store one name line when that profile's threat logging is on. |
| `set-stats <account> <user> on\|off` | Privacy | Toggles stats-off on the user's profile rows (the `stats_off` store column since b2-3; `stats=false` was the `users.lua` field, deleted C2-2); `off` also removes the user's rows from past daily files (both the `acct/user/profile` keys and the legacy `acct_user/profile` underscore keys inside the retention window). |
| `set-threats <account> <user> on\|off` | Privacy | Toggles threat-hit logging on the user's profile rows (the `threatlog_off` store column); `off` also removes the user's lines from past `/var/lib/nxd-threats` day files (dual-format like `set-stats`). New profiles start with logging off; existing rows keep logging on. |
| `live [seconds]` | Real-Time Stream | Streaming multiplexer: DoH query counts, DoT connects, firewall packet drops, rate limit triggers, file changes, sudo invocations (`[seconds]` = the DoH window, default 30, min 5 — live.sh's `IV`; invalid values → usage error). Header buckets `DoH per N s, DoT, SSH, SUDO, FILE, VPN, WEB, FW, OUT, LIMIT` — `DoH` = `N req/Ns` counts diffed from dnsdist's `/run/dnsdist/doh` bucket dump per window (counts only — DoH is not logged per request: the `*.{$DOMAIN}` site carrying the route has no `log` block); WEB = every Caddy access-log line (profile-download `/p-*` URIs re-masked to `/p-***`). Every log-derived field is stripped of control characters (`[\x00-\x1f\x7f]`, incl. ESC) at extraction since S3 — a smuggled byte can't reach the terminal; the template's own color escapes are untouched. |
| `check-ports` | Firewall Drops | UFW-blocked connections in the check window (kernel `UFW BLOCK` journal lines, local subnets and expected ports filtered — the same list `check`/`details` read via `core/checks/ports.ts`). |
| `scan-discover [ct\|traficom\|phishtank]` | Scan Candidate Discovery | Root-only cron command (hourly at :23, roadmap 6b). Fetches the three candidate sources — crt.sh certificate-transparency logs (brand-keyword queries, only certs newer than 30 days), the Traficom/NCSC-FI RSS feed (items younger than 14 days, article pages on `www.kyberturvallisuuskeskus.fi` only) and the PhishTank verified-online CSV (`data.phishtank.com/data/online-valid.csv` — human-verified phishing URLs still online, newest first) — keeps hosts containing a brand keyword and submits them to the private scan queue as `background` lane rows (own cap 50 queued rows; the user lane cap stays 100 total). Seen suppression lives in the `scan_discovery` table (hosts 30 days, RSS items rechecked after 7 days). A Traficom scam article naming no known brand is flagged (title + link in `scan-queue`, nothing queued or scanned). Prints one summary line per source (`ok`/`skipped`/`failed`); per-source failures are isolated — the command fails only when every selected source failed. An optional source argument runs one source only. It changes no DNS, repo or blocklist state. `check`'s `Discovery` row shows each source's last successful run age (`<src> <age> ago`; `-` before the first run, `unknown` when the queue DB is unreadable). |
| `scan-domain <domain-or-url>` | Private Scan Intake | Root-only intake for one bare host or URL. The host is canonicalized lowercase; userinfo, path, query string and fragment are dropped before anything is stored. Clear cases answer without a paid scan: whitelisted, already blocklisted, a known official brand domain, or a clear NXDOMAIN. Otherwise the exact-host scan cache answers first (legitimate 72 h, scam/unclear 6 h; errors retry after 15 min), then the host enters the private `/var/lib/nxd-scan/queue.sqlite` queue and a budgeted scan may start. Completed scans still write root-only evidence plus a review file under `/var/lib/nxd-scan/` (`core/scamwatch/scanner.ts` + `core/scamwatch/{intake,queue,submit,worker}.ts`). Evidence and output include `acus_consumed` and Teams `on_demand_usage` dollar spend when Devin returns them. A proposed `||domain^` line appears only when the strict local candidate rule passes: high-confidence scam evidence for a known copied brand, brand identity plus credential/payment ask, no redirect away, and not an official domain. Since roadmap 6d-2 a `candidate` verdict auto-publishes a 7-day `scan_entries` block (`scanEntryPublish` — the command can now change blocklist state; skipped when the owner already closed the entry or an active `manual` entry exists), and the closing line is verdict-aware (`candidate verdict published a 7-day scan_entries block`, `the existing block stays` when the host was already blocked, `nothing was blocked` otherwise; a `review` verdict joins the scan-queue review list); a permanent `||domain^` line in `core/lists/custom/nxd-threat.txt` still pins a host. |
| `scan-entries [add <domain> [brand-key] [days]\|remove <domain>]` | Scan Entries | Root-only management of the `scan_entries` store table — the expiring threat blocks the blocklist generator emits as threat-category "and below" records (roadmap 6d-1; renamed `scam-entries` → `block-entries` → `scan-entries` 2026-11-28 — it now sits in the scan-* command family, sorted between `scan-domain` and `scan-queue`). No arguments lists every row (`host · brand · state · expires YYYY-MM-DD · source`, `-` for an empty brand). `add` canonicalizes the host like `scan-domain`, refuses official brand domains and whitelisted names, takes an optional brand key (a `SCAM_BRANDS` key) and days (whole 1-365, default 7); an existing host is reactivated keeping its first-seen time, and the command prints `added`/`updated <host> · expires <date>`; `add` also marks the host's unreviewed `candidate`/`review` scan row reviewed (`markScanReviewed` — the owner's manual block is its own verdict), so the host leaves the `scan-queue` REVIEW list, and it never creates `queue.sqlite` when absent. `remove` closes the row (`no scan entry: <host>` when absent) and prints `removed <host>`. Every change republishes `blocklist.cdb` immediately — the block lifts or lands at once, and the every-minute `scan-worker` sweep flips expired rows. Rows also come from the scan pipeline itself since roadmap 6d-2: a `candidate` verdict auto-publishes a 7-day row (`source='scan'`), and `source='scan'` rows are revalidated by a background rescan before expiry — manual rows never revalidate. |
| `scan-queue [review <host>]` | Scan Budget + Queue | Root-only view of the private scan queue: scan-count and ACU budgets, measured dollar cost, unknown-usage count, active rows and recent scan rows. Each compact row shows state, outcome, verdict, `source` (`manual` for owner-submitted scans, `web` for public report-form submits, `ct`/`traficom`/`phishtank` for discovered ones since roadmap 6b) and scan time; a `discovery` block lists per-source counts (`<src> · <n> seen · <n> queued · <n> proposals`) plus flagged unknown-brand Traficom article links (cap 5), and a `REVIEW` block lists every unreviewed `candidate` or `review` verdict row (roadmap 6d-2). Roadmap 6d-2 also adds an `entries:` block listing the active `scan_entries` rows and a ` · revalidates <date>` mark on queue rows serving an entry's revalidation. `scan-queue review <host>` marks one done candidate/review row as reviewed (input canonicalized like `scan-domain`) — this clears it from `check`'s `scan-review` warning; a rescan of the host resets the review mark. It prints no API secret and no full session URL. Queue and scan state live in `/var/lib/nxd-scan/queue.sqlite`, separate from the account store. |
| `scan-worker` | Scan Queue Worker | Root-only cron command, normally silent. It takes `/var/lib/nxd-scan/.worker.lock` with `withFileLock`, sweeps expired `scan_entries` rows first (`sweepScanEntries`, roadmap 6d-1 — `active` rows past `expires_ms` flip to `expired` and `blocklist.cdb` republishes only when something flipped), then queues revalidations (`queueScanRevalidations`, roadmap 6d-2 — one background rescan for each `source='scan'` entry expiring within 24 h; manual entries never revalidate), removes queued rows older than 7 days, recovers `scanning` rows older than 20 minutes as errors, and scans at most one queued host when the budgets allow it. A `candidate` verdict now auto-publishes a 7-day `scan_entries` block (`scanEntryPublish`, skipped when the owner closed the entry or an active `manual` row exists — publish failure leaves the row done+unreviewed). Revalidate rows treat a precheck `blocked` as `none` (the block is the entry itself); an `official`/`whitelisted`/nonexistent precheck deletes the row and closes the scan-sourced entry early (`scanEntryRevalidationClose` — `manual` rows are never auto-closed), a `rejected` verdict closes it early too, and a `candidate` re-publishes (extends the expiry). A scan failure is queue data and still exits 0; queue/database errors or invalid budget config fail the `runJob` record. |
| `scan-reports [id\|latest]` | Scan Evidence | Read-only inspection of the scan JSON/review artifacts under `/var/lib/nxd-scan/` (the queue database itself is not a report; `core/scamwatch/reports.ts` — the JSON artifact stores the verdict/reason/summary once, in its `result` block). Without an argument it lists the newest 20 scans with time, domain, verdict, outcome and an 8-character id prefix. `latest`, a full id or a unique id prefix prints the review file and json path for a completed scan; a failed scan prints its saved error, domain, time, status, ACU use and cost. It changes no DNS, repo or scan files. |

## 2. Alarm Flag Matrix (`check`)

| Alarm Flag | Trigger Condition | Immediate Remediation Action |
| --- | --- | --- |
| `services` | Core service down (`caddy`, `dnsdist`, `unbound`, `api`). | `systemctl status <service>` and `journalctl -u <service> -n 50`. |
| `doh-test` | Synthetic loopback DoH probe through the client path — TLS to `127.0.0.1:443` (Caddy's `*.{$DOMAIN}` `/dns-query` route → h2c to dnsdist `:8053`) with the profile SNI as servername/`:authority` — failed. CAVEAT: the probe checks HTTP status only — an unknown credential still returns HTTP 200 with a REFUSED DNS answer inside, so it proves transport through both hops and TLS on the Caddy hop, not credential resolution. | Check Caddy and dnsdist (`systemctl status caddy dnsdist`; `dot-cert` covers the cert window). |
| `dot-test` | Synthetic loopback DoT probe (:853) failed. | Check dnsdist TLS listener (`127.0.0.1:8853`) and cert read permissions. |
| `adblock` | Test ad domain `ad2.doubleclick.net` failed to block. | `sudo lists-update` rebuilds the blocklist the bundle serves; `check` → `Bundle` shows whether dnsdist loaded it. |
| `bundle` | dnsdist's loaded bundle version (`/run/dnsdist/bundle.version`) is missing or differs from the disk's `current` (stage C1); a failed bundle reload also leaves the marker at the old version → the same DRIFT warn. | `sudo bundle-build` if `current` is stale; otherwise `sudo systemctl restart dnsdist` then re-check — the maintenance sweep reloads within ~1 s of a publish. |
| `lists` | A `lists-update` download failed (`last_error`), a fetched list is over 12 h stale, or the `lists` table is empty or the store is missing (the row shows `unknown`; roadmap 2b A3; `check`/`details` `Lists` row shows the fetch counts and the oldest fetch age). | `sudo lists-update` and inspect the `fail` lines for fetch problems. |
| `dns-test` | Test DNS query failed | `systemctl status dnsdist` (it owns `:53` now); `journalctl -u dnsdist -n 50`. |
| `fallback` | unbound does not answer — dnsdist is on the DNS4EU fallback path `86.54.11.1` (roadmap 4c — queries answer via dns4eu while it is up, local names don't resolve either way; `Resolver` shows `DOWN` and `fallback-down` fires when dns4eu is down too). | `systemctl status unbound`; check `journalctl -u unbound`. |
| `fallback-down` | The DNS4EU fallback `86.54.11.1` is unreachable — fires even while unbound serves, since failover would then fail. | Check dnsdist's ufw exception and WAN reachability; `check` → `Resolver` row. |
| `cert` | Caddy Let's Encrypt certificate < 30 days to expiry. | Check Caddy ACME log and `/etc/caddy/ovh.env` credentials. |
| `dot-cert` | Synchronized DoT certificate in dnsdist < 21 days to expiry, or the cert copy missing/unreadable. | Run `sudo sync-dnsdist-cert` to replicate certs. |
| `ovh-dyn` | DynHost update log missing/empty, > 15 min old, or any non-empty line lacks a `good`/`nochg` word (the log holds one labeled `<hostname> <response>` line per record — `dns.nxd.fi` + `nxd.fi`). | Verify WAN network and check `/var/log/ovh-dyn.log`. |
| `backup` | Most recent USB backup archive > 36 hours old, or no `backup.status` record yet. | Verify USB media connection and run `sudo backup`. |
| `jobs` | A tracked cron job's status file (`/var/lib/admin-audit/jobs/<name>`) is missing, stale (`public-stats` 10 min, `scan-worker` 10 min, `scan-discover` 3 h, `safesearch-update` 3 h, `lists-update` 9 h, `trim-stats` 36 h) or reports a failed run; bundle drift shows as a derived `fail bundle` entry. | Rerun the job (`sudo <name>`); `trim-stats` logs to `/var/log/trim-stats.log`, the others discard their output. For `scan-worker`, inspect `scan-queue` before rerunning it. For `scan-discover`, a failed crt.sh fetch is acceptable — the source retries on the next hourly run; rerun with `sudo scan-discover` only when all sources fail. |
| `admin-log` | `rsyslog` is not active (`systemctl is-active rsyslog` on the `Admin log` row). | `sudo systemctl restart rsyslog`; if it keeps failing check `journalctl -u rsyslog`. |
| `files` | Monitored system file modified outside `deploy`, or file-check crashed mid-run. | Review `/var/lib/admin-audit/files.log`; accept via `sudo file-check accept`. |
| `dnsdist-out` | `_dnsdist` triggered ufw outbound network drop. | Inspect Lua scripts for malicious external network requests. |
| `caddy-out` | `caddy` triggered ufw outbound network drop (egress allows TCP 443 + TCP 80 for OCSP; replies on service ports are accepted, so reply/hairpin keepalive noise no longer logs — a `[CADDY-OUT]` line now means a genuine new egress attempt). | Inspect the blocked destination in the kernel log; widen the allowlist in `server/ufw/before.rules` only if it is a legit need. |
| `profile-old` | Rendered `.mobileconfig` files in `/srv/profile` > 9 days old. | Re-render profiles: `sudo update-all-profiles`. |
| `caddy-requests` | Excessive HTTP requests (> 500 in the check window — up to 24 h, shorter after `reset-logs`; every access-log line is web traffic; DoH is not logged — the `*.{$DOMAIN}` site carrying the route has no `log` block). | Check scanner probing via `details`; tune ufw rate limiting. |
| `dropped` | Firewall dropped > 50 connections in the check window (`core/checks/ports.ts` line count). | Review the drops via `check-ports`, `live` or `details`. |
| `scan-review` | Finished scans hold unreviewed `candidate` or `review` verdicts (count on the `Scam review` row; roadmap 6b, `review` verdicts included since 6d-2). The check-all DOMAIN SCAN section also carries an `Entries` row — active `scan_entries` count plus the soonest expiry date, `unknown` when the store cannot be read (roadmap 6d-2). | Run `scan-queue` — its `REVIEW` block lists the hosts; review each one (`scan-reports` for the evidence) and mark it with `scan-queue review <host>` or by blocking the host with `scan-entries add`. A host rescanned later needs a fresh review. |
| `listening` | Unexpected listening port (not in `EXPECTED` list in `core/checks/probes.ts`), or the `ss` probe itself failed (`Listening` row shows `unknown`). | `sudo ss -tulnp` to identify the process; add to `EXPECTED` only if intended. |
| `memory` / `swap` | Available RAM < 200 MB, or swap use > 100 MB. | `details` MACHINE → Top shows the largest memory users. |
| `disk` | Available root disk < 3 GB. | `details` MACHINE → Disk shows largest dirs; `sudo apt clean`. |
| `temp` / `load` | CPU > 80 °C, or 15-minute load average ≥ 1.0. | Check cooling; `details` MACHINE → Temp (throttle count). |
| `cpu-wait` | Processes waited for CPU ≥ 10 % (5-minute PSI average, `/proc/pressure/cpu`). | `details` MACHINE → Pressure and Top; `htop`. |
| `ssd` | SMART not PASSED, life < 80 %, SSD > 60 °C, or any reallocation / program / erase failure. | `details` MACHINE → SSD rows; `sudo smartctl -a /dev/sda`; plan replacement and verify backups. |

## 3. Triage Decision Matrix

| Observable Symptom | Probable Failure Layer | Verification Command |
| --- | --- | --- |
| DoT, `.mobileconfig` downloads, the public page and profile DoH (`:443` `/dns-query` — the portless profile URL) fail; LAN DNS keeps working. | **Caddy** (the `:443` `/dns-query` route dies with it — `doh-test` fails too) | `systemctl status caddy` |
| DoH fails (connect/TLS/HTTP error) and/or DoT fails. | **dnsdist** (DoH h2c :8053 + DoT :8853 — profile DoH on `:443` reaches it through Caddy first) | `systemctl status dnsdist`; on mini `nc -zvw3 127.0.0.1 8053` |
| DNS queries time out; LAN clients completely down. | **dnsdist** (owns :53 for LAN/VPN/loopback since C1) | `systemctl status dnsdist` |
| `check` warns `fallback` (`Resolver · FALLBACK dns4eu`, or `DOWN` when dns4eu is down too): new queries resolve via DNS4EU while it is up; local names (`mini`, `*.lan`) stop resolving either way. | **unbound** — dnsdist fails over to the DNS4EU fallback only while unbound is down | `systemctl status unbound` |
| External DoH/DoT fails; local LAN DNS works normally. | **DynHost WAN IP** | Inspect `/var/log/ovh-dyn.log` & check `check`. |
| TLS handshake rejected by client devices. | **Certificates** | Run `check` and `sync-dnsdist-cert`. |
| Page loads stall intermittently on heavy asset websites. | **Rate Limits** | Inspect `live` and `cat /run/dnsdist/ratelimit.stats`. |
| Single device fails while all other devices succeed. | **Profile Token** | Verify profile via `show-profile <account> <user> <profile>`. |

### Suspected Break-In: Evidence Collection

`collect-evidence.mts` is a **Mac-side** tool (deployed via the `commands/` dir entry but never run from the server — the repo copy on the Mac is the one run): an intruder may have altered the server's copy, so always run the repo copy from the workstation.

```bash
scp commands/system/collect-evidence.mts <user>@<server>:/tmp/
ssh -t <user>@<server> sudo node /tmp/collect-evidence.mts   # writes /dev/shm/evidence-<host>-<ts>.tgz + .sha256 (600)
rsync -av '<user>@<server>:/dev/shm/evidence-*' ~/nxd-evidence/ && shasum -a 256 -c …
ssh <user>@<server> 'rm /dev/shm/evidence-* /tmp/collect-evidence.mts'
```

Collects volatile state first (who/last/ps/ss/ufw/iptables/nft — every spawned tool runs by its absolute `BIN` path, no PATH lookup), `dpkg --verify`, files changed ≤ 7 days, SUID/SGID files, journal (3 d), and copies of `/var/log`, `/etc`, `/opt/nxd`, ssh dirs into `state/` + `files/` with `MANIFEST.sha256`. INVARIANT: package contains secrets (`/etc`, ssh dirs) — keep encrypted, never share. Full procedure: owner manual "Epäilty murto".

### Diagnostic One-Liners
```bash
# Validate daemon configuration syntax
sudo -u _dnsdist dnsdist --check-config -C /etc/dnsdist/dnsdist.conf
sudo sh -c 'set -a; . /opt/nxd/dns/config.env; caddy validate --config /etc/caddy/Caddyfile'

# Test profile filtering — the loopback bind maps to u/nxd/markus/default (dnsdist.conf BINDS)
dig +short @127.0.0.1 doubleclick.net                         # Expects 0.0.0.0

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

Account commands read and write the `accounts` table in `/var/lib/nxd/data.sqlite` since roadmap 2(b2-2) (`accounts.lua` is retired): each write is one `writeStore` transaction with a single audit line — `add-account <id>` (the shared 150 qps `@id` limit commits in the same transaction), `set-quota <acct> <mu> <mp>`, `del-account <acct>` (row + `@acct` limit + the account-level own-domain rows in one transaction); every commit republishes `users.cdb`+`config.cdb`.

### User Commands
- `add-user <account> <name> [qps]`: Provision user under account (auto-creates `default` and `none` profiles — `none` filters nothing; `add-profile` adds the rest).
- `show-users`: List all users — account groups, per-user limits, profile names (`acct/user` keys).
- `show-user <account> <user>`: Inspect specific user, member profiles, and active QPS caps.
- `del-user <account> <user>`: Delete user, purging profiles, limits, its user-level own-domain rows, and each deleted profile's past-day threat-hit lines.

### Profile Commands
- `add-profile <account> <user> [profile_name]`: Provision profile (`default`, `ads`, `threat`, `kids`, `none`); a missing user is created under that account.
- `del-profile <account> <user> <profile_name>`: Remove profile and its past-day threat-hit lines (no last-profile guard — the users row goes with the last profile via `deleteUserRowIfProfileless`, so `del-user` then reports `user not found`). Refuses when the deployed `dnsdist.conf` binds the profile's `u/<acct>/<user>/<profile>` alias — `profile <acct>/<user>/<profile> is bound in dnsdist.conf` (stage C1, the MAC-client guard's replacement; unbind in the conf first).
- `show-profile <account> <user> <profile_name>`: Print endpoints (iOS mobileconfig URL, Android DoT FQDN, DoH URL).
- `rotate-sni <account> <user> <profile_name>`: Generate new random DoT/DoH credential — the SNI (re-renders the mobileconfig since the DoH URL embeds it; reinstall the profile).
- `rotate-download-path <account> <user> <profile_name>`: Generate new random iOS mobileconfig download URL.
- `update-profile <account> <user> <profile_name>`: Re-render Apple `.mobileconfig` file for profile.
- `update-all-profiles`: Re-render all system iOS `.mobileconfig` files.

User/profile writes go to the `users`/`profiles` tables in `/var/lib/nxd/data.sqlite` since roadmap 2(b2-3) (readers moved to the store in b3; `users.lua` deleted C2-2): each write is one `writeStore` transaction with a single audit line and the `users.cdb`/`config.cdb` republish every commit does — `add-profile <acct>/<user> <prof>` (a post-commit failure compensates with a second transaction and a `… rollback` audit line), `del-profile <acct>/<user>/<prof>`, `rotate-sni|rotate-download-path <acct>/<user>/<prof>` (a secret that already changed fails `conflict` instead of silently matching nothing), `set-stats <acct>/<user> on|off`, `set-threats <acct>/<user> on|off`. `add-user`/`del-user` produce these same per-profile lines — `del-user` stays one transaction per profile and can still stop partway.

### Own-Domain Commands
- `allow-domain <account> <user> <profile|all> <domain>` | `@<account> <domain>`: Allow an exact name or `*.name` (`kind='regex'`, `(\.|^)name$` semantics) for the target; kids/threat profile allows ask `(y/n)`.
- `deny-domain <account> <user> <profile|all> <domain>` | `@<account> <domain>`: Same syntax, deny rule — never prompts.
- `del-domain <account> <user> <profile|all> <domain>` | `@<account> <domain>`: Remove the rule (both actions of the name+kind); `not-found` when absent.
- `show-domains <account> <user> [profile|all]` | `@<account>`: List own rules — every level affecting a user (user, each profile, account), one level, or the account level; reads the `own_domains` table (a missing store fails the target lookup — `user not found:` / `unknown account:` / `profile not found:`).

Since C2-1 the commands are store-only: the rule lands in the `own_domains` table via `writeStore` (audit `own-domain allow|deny|del <level> <target> <name>`) and `users.cdb` re-embeds on the same commit (live ~1 s later via the bundle watcher). Max 200 rules per level target — `profile` counts allow+deny together, `user`/`account` count per action. `del-profile`/`del-user`/`del-account` drop the level's rows too, inside the delete's own transaction — the delete's audit line covers it, there is no separate `own-domain drop` line (del-profile drops the user-level rows as well when the profile was the user's last); `openStore` sweeps already-orphaned rows on every open.

### Rate Limiting Commands
- `rate-limit`: Display active limits table for client IPs, users, and accounts.
- `rate-limit <target>`: Show one limit — `<account> <user>`, `@<account>` or `ip` (`no limit` when unset).
- `rate-limit <account> <user> <qps>`: Set per-profile QPS cap for the user (0 = unlimited; the `acct/user` key).
- `rate-limit @<account> <qps>`: Set pooled QPS cap for account (0 = unlimited).
- `rate-limit ip <qps>`: Set global per-client-IP QPS cap.

Read mode reads the `limits` table since roadmap 2(b3-1); write mode goes to the SQLite store since roadmap 2(b2-1): one `BEGIN IMMEDIATE` transaction, then `users.cdb`/`config.cdb` republish (the `_ip` limit feeds `config.cdb`'s `ip` key; `limits.lua` deleted C2-2) and a `rate-limit <target> <qps>` line lands in `/var/lib/admin-audit/data.log`; a publish failure after the commit leaves the database ahead of the bundle until the next write. `ip` still restarts dnsdist; `0` removes a user/account limit but keeps an explicit `ip 0`.

### Operations & Maintenance Commands
- `deploy [status | dry-run | <commit>]`: Sync Git repository to server with automatic rollback safety. Dir manifest entries mirror the repo tree — files that left the repo are deleted on the server (each backed up under `/var/lib/nxd-deploy/prev` first) — and stale `/usr/local/{bin,sbin}` symlinks pointing into `/opt/nxd/` but missing from `server/links` are removed; every pending removal prints before the `(y/n)` prompt, as do the links to create or repoint. A post-copy action that fails is recorded in `/var/lib/nxd-deploy/pending` and rerun on the next deploy together with the links step; `deploy status` lists it under `pending actions from the last failed deploy:` instead of reporting the server in sync. The header line prints a tag name next to any hash whose commit carries a tag (`repo: <hash> (<tag>)`); `deploy status` does not fetch, so a pushed tag shows only after the next fetching deploy mode.
- `file-check [accept]`: Inspect file checksum drifts; accept current state as clean baseline. No generated `.lua` data file is left watched — the store-generated `data/*.lua` set was deleted with C2-2, `safesearch.lua` left at roadmap 4d D2.
- `sync-dnsdist-cert`: Replicate Let's Encrypt wildcard certificate to dnsdist and restart daemon — verifies the source pair first (both parse with `openssl`, cert and key public keys match; a bad pair fails before anything is copied or restarted).
- `wg-psk inventory|rotate <peer>|verify <peer>|rollback <peer>`: WireGuard shared-key (PSK) management (roadmap 12 stage 1, `core/system/wireguard.ts`). `inventory` prints one `peer ip=… psk ok|missing|different copy ok|missing|different handshake <age>` row per PiVPN peer — key material never prints; exits 1 when a protection value is missing or different, and aborts naming both peers when two peers share one `PresharedKey` (a missing transfer copy alone does not fail). `rotate`/`rollback` ask `(y/n)` first — they break that peer's tunnel until the device gets the updated config. `rotate` requires every stored copy to match the server config, backs the old key up under `/etc/wireguard/psk-backups/`, rewrites the key file, server block and both client configs, applies it with `wg set`, and restores the old key everywhere on failure. `rollback` restores the newest backup the same way. `verify` passes only when the runtime key matches the config and the latest handshake is fresh (< 5 min) and newer than the recorded rotation time — print `verify <ip>: ok · handshake <age>`. Peer refs are the client name or its `10.233.34.x`-style IPv4 (resolved against `AllowedIPs`, no hard-coded subnet).
- `update-caddy [--build-only]`: Rebuild Caddy with `ovh` and `layer4` plugins via `xcaddy`.
- `build-public-page [account user]`: Compile static landing page HTML from template (cards and tabs in the script, layout in `public-page.template.html`); updates the live page when it is on; building for a user other than `(nxd, public)` asks `(y/n)` first (no arguments = `nxd public`); file errors exit non-zero (tolerated before — a failed write could still print the `built` line).
- `public-page on | off`: Publish or disable public landing page at `/srv/public-root`; file errors exit non-zero (tolerated before — a failed copy or `rm` could still print the success line).
- `backup`: Execute the asymmetric `age` encrypted backup to the USB drive (post-quantum `age1pq1…` recipient in `backup-recipient.txt`) — the whole flow in one run (mount → archive → encrypt → audit-log mirror → 7-day prune → status → unmount); cron (`/etc/cron.d/nxd`) runs it nightly, `sudo backup` on demand. The archive's `state/` also carries `data.sqlite`, a consistent snapshot of `/var/lib/nxd/data.sqlite` (mode 600; `data-db.txt` records `snapshot`/`absent`/`failed` — a failed snapshot never fails the backup).
- `reset-logs`: Reset the `check`/`details` reporting-window counters (writes the epoch to `/etc/check-reset`); logs are not deleted.
- `commands`: List all available administrative CLI commands.
- `api-ctl <action>`: Root-only JSON action runner for the API service (`commands/api/api-ctl.ts`); `check` returns the `getCheck` data, `getAccount <accountId>` returns one account's details, `getAccountUsers <accountId>` one account's users, `getUser <accountId> <userName>` one user and `getUsers` every profile row — all as JSON. `submitScan <domain>` submits a public report-form domain to the scan queue (`submitScan(ctx, arg, 'web')` — `source='web'`, user lane) and returns only `{host, status}` where `status` maps the internal `ScanSubmitResult` kinds to the five public answers: `blocked`, `nonexistent`, `official`, `whitelisted` pass through and every other kind (`queued`, `active`, `cached`, `backoff`, `queue-full`, `seen`) answers `'received'` so queue state stays private; an invalid domain surfaces `{error:{kind:'invalid'}}`. The API calls it through `api/server/ctl.ts` via the narrow `nxd-api` sudoers rule.
- `lists-update`: Sync the `lists` table to the repo catalog `LIST_SOURCES` first (C2-1 — missing urls added, departed urls removed, categories updated without resetting fetch status; a new blocklist just goes into `LIST_SOURCES`), then download every row to `/var/lib/nxd/lists/<sha256(url)[:16]>.txt` (cron 4×/day at :50; `core/lists/fetch.ts`). `file://` urls read the deployed file under `/opt/nxd/dns/lists/` only; other urls fetch with a 120 s timeout. Prints `ok <names> <url>` / `fail <reason> <url>` per list and `lists: <ok>/<total> ok`; exit 1 when any failed or the table is empty. A fetch error, a body over 128 MiB (`list too large`), a redirect hop off https (`redirect: 'manual'` per-hop — every requested url and each resolved `Location` must stay `https:` → `insecure redirect`, more than 8 hops → `too many redirects`; the non-`https:` final `res.url` check stays as a second layer), a fetched list with zero name-shaped lines (an empty `file://` list is legitimate — the repo owns it) or a fetched list shrinking under a third of the stored `name_count` keeps the last good file and sets `last_error`; `file://` lists skip the shrink check; success rewrites the file atomically (only on change), stamps `last_ok`/`name_count` and clears `last_error`. Orphan `*.txt` files whose url left the table are deleted. Since A4 a non-empty run also rebuilds `blocklist.cdb` and appends `blocklist.cdb: <names> names (<files> files, <missing> missing, <skipped> skipped)` + `bundle: v<n>|unchanged` lines (the `writeStore` inside already refreshed `users.cdb`+`config.cdb` into its own version).
- `bundle-build` (roadmap 2b A4 + stage C1): rebuild all three CDBs and publish the next bundle version by hand — `blocklist.cdb` from the downloaded lists, `users.cdb` and `config.cdb` from the store — under `/var/lib/nxd/bundle/v<n>/` with the `current` symlink flipped atomically (sha256-verified MANIFEST, CDB read-back verification before flip, newest 3 kept, unchanged inputs → no new version) — every publish serializes on `/var/lib/nxd/bundle/.publish.lock` (~180 s wait, then `bundle publish is busy, try again`). Prints `blocklist.cdb: <n> names (<f> files, <m> missing, <s> skipped)`, `users.cdb: <n> keys`, `config.cdb: <n> keys`, `bundle: v<n>` or `bundle: unchanged`; a missing store is refused (`data store missing`). The cron `lists-update` and every store write already keep it fresh; this is the manual/DR path. `why`/`inspect` read it through `currentCdb` and dnsdist serves from it since C1.

## Daily query stats

- dnsdist counts every forwarded/blocked query per profile (key `acct/user/profile`) and for the whole service (`_all`); blocked = the request-path spoof-block decision (A `0.0.0.0` / AAAA `::` / NODATA, the Pi-hole-`NULL` shape dnsdist spoofs/forges since C1) plus a response-path uncloak whose `dr:getContent()` + `newDNSPacketOverlay` CNAME scan finds a blocked target and forges the answer.
- Written every 60 s and at midnight to `/var/lib/nxd-stats/YYYY-MM-DD.stats` (`<key> <queries> <blocked>`); today's file is reloaded on restart. SafeSearch spoofs and refused queries are not counted. No names, times or IPs.
- `stats=false` users count only into `_all`; rows of removed or stats-off users are dropped from today's file on the next write and from past files by `stats_drop` (`del-profile`, `set-stats off`).
- Profiles a `dnsdist.conf` `BINDS` entry serves (KI-SERVER-01 §5 — e.g. the TV box's `/32`) are protected by `checkProfileBind`: `del-profile`/`del-user` refuse while the bind text is in the deployed conf.
- Retention (`trim-stats.ts`, cron 00:20): per-profile rows 90 days; `_all` is kept (anonymous, one line per day).
- Full per-query logging is off everywhere (dnsdist/unbound log nothing per query); these files are the only query counts, while threat-hit blocks can store one name line per hit when that profile's threat logging is on. `details` DNS line shows today's `_all`.
- Public page: `public-stats.ts` (cron every minute) writes `{"updated":"HH:MM","from":"YYYY-MM-DD","p":[{"q","b"}×4]}` (today, 7 days, 30 days, all time; `from` = first day with stats) from `_all` to `/run/nxd-public/stats.json` only while the page is on; the page shows the four periods in a 2×2 grid with block % and a bar. INVARIANT: service totals only, never per user or profile.


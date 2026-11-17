# Decision: how logging should work on the server

Date: 2026-11-17. Report only — nothing was changed.

**In short:** option 1 was decided (2026-11-17). The hourly `save-admin-log` archiver is replaced by rsyslog writing `auth.log` directly, the journal stays in RAM, and log2ram is removed together with the repo code that exists only for it (`trim-caddy-log` included). This is the only option that meets all four fixed requirements with the fewest moving parts — and it closes the reboot gap today's setup has. Every open question was answered with the recommendation; the answers are in the "Open questions for the owner" section.

## Question

Three linked choices in one design: (a) replace the custom admin-audit archiver (`core/system/save-admin-log.ts`) with rsyslog writing auth events straight to disk; (b) keep the journal in RAM (`Storage=volatile` today) or move it back to disk; (c) remove log2ram or keep it, including the repo code that exists only because of it (e.g. `core/system/trim-caddy-log.ts`).

Fixed requirements: query data and firewall logs max 24 h; admin logs (ssh, sudo, login) 30 days in total; nothing lost at a planned reboot; as few moving parts as possible.

## Current state

**Verified on mini this session** (owner ran the commands):

- rsyslog is **not installed** and no unit exists: `dpkg-query` → `unknown ok not-installed`, `systemctl is-active` → `inactive`, `is-enabled` → `not-found`. Adopting it means installing a package, not just dropping a config.
- log2ram is the **Debian trixie package** `1.7.2+ds-1+b1` from `deb.debian.org` (not the azlux repo, not a manual install). `/etc/log2ram.conf`: `SIZE=256M`, `PATH_DISK="/var/log"`, `JOURNALD_AWARE=true` (set twice, lines 35 and 41). `log2ram-daily.timer` flushes RAM → `/var/hdd.log` at 23:55 (last run 2026-11-16 23:55).

**Pipeline today (repo-verified):**

1. **Admin audit.** journald (volatile RAM) → hourly `save-admin-log.timer` (`OnCalendar=hourly`, `RandomizedDelaySec=120`, `server/systemd/save-admin-log.timer`) → `core/system/save-admin-log.ts` queries journalctl for `ssh.service` + `_COMM=sudo|su|login` over a `--since` window (`admin-log.status` − 1 h, `:35-49`), sorts by timestamp, dedups whole lines, appends to `/var/lib/admin-audit/auth.log`, and writes `admin-log.status` only when journalctl exits 0 (`:50-64`). `check` reads the status file for the "Admin log" row and warns `admin-log` when it is older than 2 h or missing (`core/checks/check-all.ts:436-447`, `core/checks/status.ts:57-63`). `logrotate` rotates `auth.log` daily, `rotate 22` (`server/system/logrotate-admin-audit`) → 23 days on disk; the nightly `infra-backup-*.tgz.age` archives kept ~7 days on USB include `var/lib/admin-audit` (`core/system/backup-infra.ts:79`, pruned by `backup-disk.ts:75-86`) → **30 days total ✓** (the separate `rsync -a --delete` admin-audit mirror adds no days — it copies the same ≤ 23-day window).
   - **Reboot gap — the requirement that fails today.** The journal is RAM-only and the archiver runs hourly, so at *every* reboot — planned or not — the auth entries since the last run (up to ~1 h) are lost. Recorded as backlog item #2 (`docs/plans/pre-vps-backlog.md:10`). The same mechanism already lost 2026-11-05 → 2026-11-13 once (`docs/work-log-archive/2026-11.md:847`).
   - **Hidden coupling:** `save-admin-log.service:7` runs `file-check` as `ExecStartPost` — that is file-check's **only** periodic trigger (no cron line, no other timer). Removing the service orphans file-check's hourly drift detection.
2. **Query data (≤ 24 h).** Caddy writes one line per DoH request to `/var/log/caddy/access.log` and rotates it itself: `roll_interval 1h`, `roll_size 10mb`, `roll_keep 10`, `roll_keep_for 24h` (`server/caddy/Caddyfile:26-32`). Hourly cron `trim-caddy-log` (`server/cron/nxd:3`) additionally deletes rotated files older than 1440 min (`core/system/trim-caddy-log.ts:21-34`) — a duplicate of Caddy's own `roll_keep_for` — and `rm -f`s the log2ram disk copies under `/var/hdd.log/{caddy,pihole}` (`:35-59`). Finding #4 of the scan: **the whole job exists because log2ram mirrors `/var/log` to disk**, which is the only place rotated logs could outlive 24 h. Pi-hole's `pihole.log` is emptied daily by logrotate (`docs/ki/server/04-operations-and-deploy.md:64`). `/var/log` itself is the 256 MB log2ram tmpfs; the 23:55 timer mirrors it to `/var/hdd.log`.
3. **Firewall (≤ 24 h).** UFW `BLOCK` kernel lines live only in the volatile journal and are read by `core/checks/ports.ts:18-33` (the `check`/`details`/`check-ports` window) and streamed by `core/system/live.ts` (`journalctl -kf`). `MaxRetentionSec=1day` caps them at a day anyway — requirement met either way.
4. **journald config** (`server/system/journald-size.conf`): `Storage=volatile`, `RuntimeMaxUse=30M`, `SystemMaxUse=30M`, `MaxRetentionSec=1day`, **`ForwardToSyslog=yes`** — the journald half of an rsyslog path is already deployed.
5. **log2ram couplings in the repo:** `ctx.log2ramDir` (`core/runtime/context.ts:31,101`), the second half of `trim-caddy-log.ts`, `etc/log2ram.conf` in the backup file list (`core/system/backup-infra.ts:40`), `tests/helpers.ts:448`, `tests/core/system/trim-caddy-log.test.ts`, KI `01:23`, `04:70,84,91,124` and `05:115`, manuals `02:32,473,501,694`, `05:59`, `06:466`. Also: the `log-space` warning is `df /var/log` > 80 % (`check-all.ts:374-376`, `machine.ts:434-435`) — measured on the 256 MB tmpfs today; on the root filesystem it would silently become a second root-disk check.

**Vendor docs (Debian 13 / trixie — verified):**

- rsyslog is in trixie (`8.2504.0`) but Debian has not installed it by default since Debian 12 — journald is the default logger.
- Debian's shipped `/etc/rsyslog.conf` loads `imuxsock` + `imklog` and writes the classic file set: `*.*;auth,authpriv.none → /var/log/syslog`, `auth,authpriv.* → /var/log/auth.log`, plus `cron`/`kern`/`mail`/`user` logs, rotated weekly × 4. `$IncludeConfig /etc/rsyslog.d/*.conf` sits *before* those rules.
- journald `ForwardToSyslog=yes` forwards every received message to `/run/systemd/journal/syslog` as it arrives — **independent of `Storage=`** (the man page: even `Storage=none` still forwards). rsyslog's `imuxsock` picks it up through the systemd-provided socket. Volatile journal + rsyslog is a supported combination.
- **Privacy trap:** the stock rules would put UFW `BLOCK` kernel lines into `/var/log/kern.log` and `/var/log/syslog` with weekly × 4 rotation — that breaks the 24 h firewall cap. The deployed rsyslog config must therefore *own the ruleset* (write only the admin-audit stream), not just add a file alongside the defaults.
- log2ram upstream syncs RAM → disk at shutdown as well, so a planned reboot loses nothing under either option; a power loss loses up to a day of RAM-held logs either way.
- rsyslog keeps its output files open, so rotation needs a HUP to reopen them. The package ships `/usr/lib/rsyslog/rsyslog-rotate` — `systemctl kill -s HUP --kill-whom=main rsyslog.service` — and Debian's own logrotate config runs it under `postrotate` with `sharedscripts`.
- Debian's log2ram package has a cosmetic bug (#1122989): its logrotate snippet lands in `/etc/logrotate.d/log2ram/` and is ignored.
- The seqnum-ordering bug behind the November incident is still unrooted (leads: upstream systemd ≥ 254, issue #30092; or log2ram's `JOURNALD_AWARE` rotate at sync/shutdown — `docs/work-log-archive/2026-11.md:848`). Once the archiver is gone, **nothing consumes journal order or cursors any more**, so the bug stops mattering regardless of its cause.

## Options

### 1. rsyslog writes auth.log; journal stays volatile; log2ram removed (recommended)

- (a) `apt install rsyslog`; deploy a **replacement** `/etc/rsyslog.conf` (tracked via `server/manifest`, conffile owned by deploy): `imuxsock` + one rule `auth,authpriv.* → /var/lib/admin-audit/auth.log`, synchronous writes (no `-` buffered flag), ISO-8601 timestamp template to match today's look. The admin-audit logrotate block gains `sharedscripts` + `postrotate /usr/lib/rsyslog/rsyslog-rotate` so rsyslog reopens `auth.log` after each rotation (the block also covers `files.log`, so the script must run once, not per file). Remove `save-admin-log.ts` + its `commands/` wrapper, the two units, `admin-log.status` plumbing (`status.ts:57-63`, `check-all.ts:436-447`), and its tests. Move `file-check`'s hourly trigger to cron (one line in `server/cron/nxd`) and probe `systemctl is-active rsyslog` for the new liveness signal.
- (b) Keep `Storage=volatile`: the journal's remaining jobs — firewall lines for `check-ports`/`live` and current-boot service logs — need ≤ 24 h / current boot only.
- (c) Remove log2ram (`systemctl stop log2ram` syncs RAM → disk per upstream docs; then `apt remove`, then remove `/var/hdd.log`). `/var/log` lands on the SSD — the write load is small: owner estimate ~22 k DoH requests/day × ~1–2 KB per JSON line ≈ 20–45 MB/day (~15 GB/year), negligible wear for a real SSD. Caddy's `roll_keep_for 24h` now enforces the query cap alone → **delete `trim-caddy-log.ts` entirely** plus its cron line, tests, `ctx.log2ramDir`, the backup-list entry, and the docs rows. `log-space` is dropped (it would duplicate the `disk` check).
- Cost: medium — one package installed and one removed on mini, one new tracked config, deletions across ~10 repo files plus KI/manual updates. All reversible (reinstall package, git history).
- Risk: low-medium. rsyslog is the standard Debian daemon; the real trap is keeping stock rules (firewall lines on disk > 24 h — avoided by owning `/etc/rsyslog.conf`). log2ram removal is a mount change done on the server in a guided step.
- Makes easier: deletes a whole mechanism class (timer + `--since` window + dedup + status file + `ExecStartPost`), closes the reboot gap completely, makes the seqnum bug moot, puts `/var/log` permanently on disk (Caddy's log even survives reboot while staying ≤ 24 h), and removes a package + mount + mirror to carry into the VPS move.

### 2. rsyslog + volatile journal + keep log2ram

- Same as option 1 for (a) and (b). log2ram stays: the Caddy access stream keeps landing in RAM (flushed 23:55 and at shutdown), and `trim-caddy-log` keeps its `/var/hdd.log` half — still required, because the mirror is the only place rotated logs outlive 24 h. All couplings, the package, the timer and the mirror stay.
- Cost: medium-low — a subset of option 1's work.
- Risk: low — same rsyslog points; keeps the one component that is an unverified suspect in the seqnum bug.
- Makes easier: preserves the SSD-wear argument untouched while still deleting the archiver and closing the reboot gap.

### 3. Keep as is

- Zero work. Keeps: the hourly archiver and its status plumbing, **the ~1 h auth loss at every reboot** (fails "nothing lost at a planned reboot"), log2ram and all its repo couplings; finding #11 of the scan stays open.
- Cost: none now. Risk: the known reboot gap, plus the seqnum bug stays load-bearing because the archiver depends on journal order/dedup. Makes easier: nothing.

### The journal question (b) — the same answer in every option

Both recommended options keep `Storage=volatile`. Moving back to disk (`Storage=persistent`, `/var/log/journal` — real disk once log2ram is gone) buys only cross-boot service and firewall history; no requirement needs it, and `MaxRetentionSec=1day` already bounds what exists. It costs SSD writes for the entire journal stream and re-exposes the unverified seqnum bug — though with rsyslog doing the audit path, a recurrence could wedge nothing, so persistent becomes a safe *optional* experiment later. Recommendation: keep volatile now.

## Recommendation: option 1

It is the only option that meets all four fixed requirements — auth events hit disk continuously (nothing lost at a planned reboot), 30-day retention rides the unchanged `auth.log` + `rotate 22` + the 7-day USB archives, query and firewall data stay ≤ 24 h, and the part count *drops*: one standard daemon + one config file replaces a custom timer/window/dedup pipeline, and log2ram's removal deletes more machinery than anything else here. The backlog already pointed this way (`docs/plans/pre-vps-backlog.md:9-11`, class A #1–#3); this report adds what the backlog did not know: rsyslog is absent, the stock ruleset would break the firewall cap, `file-check` loses its trigger, `trim-caddy-log` becomes fully deletable, and `log-space` changes meaning.

## Open questions for the owner

1. **Option pick:** option 1 (remove log2ram), option 2 (keep it — the backlog marked removal "optional — owner's own decision"), or option 3 (keep everything)? Recommendation: **option 1.** **Decided (2026-11-17): option 1.**
2. **Coverage:** keep today's exact set (sshd + sudo + su + login — needs a program-name filter) or take Debian's standard `auth,authpriv.*`? Note: today's `_SYSTEMD_UNIT=ssh.service` also catches systemd's own "Started/Stopped ssh.service" lines, which the facility rule drops (they carry the `daemon` facility); `auth,authpriv` instead adds PAM session lines. Recommendation: `auth,authpriv.*` — the classic auth stream, and the extra lines are admin-relevant. **Decided (2026-11-17): `auth,authpriv.*`.**
3. **Liveness probe:** replace the `admin-log.status` freshness check with `systemctl is-active rsyslog` (same probe style as the four daemons), or drop the "Admin log" row? Trade-off to accept: service-up proves the daemon lives but not that a message flowed; today's status file proved an end-to-end run every hour. Recommendation: is-active — a stopped rsyslog is the only realistic silent-loss path left. **Decided (2026-11-17): `is-active rsyslog`.**
4. **file-check trigger:** move its hourly run to one cron line in `server/cron/nxd`? Recommendation: yes — same scheduler as the other hourly jobs. **Decided (2026-11-17): yes.**
5. **`log-space`:** after log2ram removal it re-measures the root disk. Drop it, or repoint it at `/var/log/caddy`? Recommendation: drop — the `disk` check covers the filesystem. **Decided (2026-11-17): drop it.**

## Could not be verified

- Which syslog facility each of today's senders uses when forwarded (assumed `auth`/`authpriv` per Debian's stock `auth.log` rule and standard syslog behaviour; not measured per program on this system). Checked indirectly, not on the wire.
- Whether Debian's rsyslog package auto-enables its service on install (postinst behaviour not read end-to-end); the plan must confirm `is-enabled`/`is-active` after `apt install`.
- The Debian log2ram package's exact removal path (whether its prerm/service stop performs the final sync before unmount); upstream docs say the service syncs at stop — confirm on the server during the guided step.
- The actual write volume of `/var/log` (the Caddy access log is per-request; size not measured) — the SSD-wear trade-off is a judgement call on that basis.
- That nothing outside this repo's knowledge writes to `/var/log` or `/var/hdd.log` on the server.
- The seqnum-bug root cause stays unverified; irrelevant under the recommendation either way.

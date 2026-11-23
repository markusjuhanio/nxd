# Roadmap — the nxd work order

Status: active (2026-11-18). This file is the single source of truth for what to do and in what order; every item links its decision doc or plan when one exists. **New open items — from decision reports, scans, reviews or deferred tasks — are recorded here, not in scattered notes.** Each item becomes its own Planned task with its own plan file (`.agents/plans/`) when picked up.

Collected from `pre-vps-backlog.md`, `ts-core.md`, `b2b-readiness.md` (all retired 2026-11-18 — git history) and the work-log open items of 2026-11-09. Scan sources: "first report" = `~/scan-reports/workarounds-2026-11-17-first.md`, "second report" = `.agents/reports/workarounds-core-commands-server.md` (git-ignored scratch, removed 2026-11-19 — each item's own text holds what is needed; decision reports gather fresh evidence from the code).

**Model tags** (owner-set 2026-11-19): the default worker for every task — implementation steps and the smaller decisions in item 4 included — is **SWE-2 Flash Max**; reviews always run on **SWE-2 Max** via the `review` subagent profile; **Fusion** = Claude Opus 5.5 High + SWE-2 Flash Max sidekick, run in Devin Desktop. **Fusion** runs the Target architecture decision report (2b), the final base check (4d), the pre-move infra scan and the re-scan comparison (item 8) — Fusion only writes its report to `.agents/reports/`, then a SWE-2 Flash Max session reviews it, moves it into place and commits.

**How to run**:
- A decision item: `/decision-report docs/plans/roadmap.md item N`.
- With Fusion, add `draft`: `/decision-report draft docs/plans/roadmap.md item N` (report to `.agents/reports/`, no review, no commit). Then a new session on the default worker: `review .agents/reports/<file>, move it into place and commit`.
- An implementation step: `Plan from roadmap item N`.
- After an item is done, regenerate the feature list: explain project features.

## 1. core/commands typed split — step 5b

**Model: SWE-2 Flash Max.**

Decision: `docs/plans/decisions/2026-11-17-core-commands.md` (option 2, widened 2026-11-18: all commands convert). Steps 0–5a and all of 5b done; 5b split into four tasks + one fix (owner 2026-11-19), in this order:

- **5b-1 backups + restore** — **done** 2026-11-19, commit `implement core/commands split step 5b-1` — `backup-infra`, `backup-disk`, `restore-test`, `trim-stats` (core side `core/dnsdist/stats.ts` already typed — verify); hidden error #5 (teleporter export fails → finish the backup, record it in the status file, exit non-zero; the `check`/`details` status readers change together); `execCode` copy in `backup-disk`.
- **5b-2 public page + commands** — **done** 2026-11-19, commit `implement core/commands split step 5b-2` — `build-public-page`, `public-page`, `public-stats`, `commands`; hidden error #3 (tolerated file errors become real errors).
- **Caddy access-log fix** — **done** 2026-11-19, commit `fix caddy access-log nested fields` (`ab61656`) — `caddyEntry` (`core/checks/probes.ts`) read `remote_ip`/`uri` flat but the real log nests them under `request` → `details` showed DoH IDLE and `check` Other IPs = 0 since `6ece109`; fixed the parse and the flat test fixtures.
- **5b-3 live** — **done** 2026-11-19, commit `implement core/commands split step 5b-3` — `live`; folds: `journalctl -k -f` ×3 → one stream, Caddy regexes → `JSON.parse` via `caddyEntry`, `hms` → `localYmdHms`.
- **5b-4 updaters** — **done** 2026-11-19, commit `implement core/commands split step 5b-4` — `ovh-dyn`, `update-caddy`, `sync-dnsdist-cert`, `safesearch-update`; folds: `execCode` copies (`update-caddy`, `sync-dnsdist-cert`), `installAs` create-case (`sync-dnsdist-cert` → `installOwned`), `sedValues` copy left from 5a (`update-check.ts`).

`collect-evidence` stays standalone (no core file); `deploy` is `server/deploy.ts`, not a core/commands pair.

## 2. Data source: SQLite + generated Lua — then implement

**Model: SWE-2 Flash Max.**

Decision: `docs/plans/decisions/2026-11-19-data-source.md` (option 3, decided 2026-11-19 — B2B target: cheapest before any customer; Phase 2 sub-accounts/roles/change-history need relations and transactions). `node:sqlite` (root-only) holds the data; `users.lua`, `limits.lua`, `debug.lua` are generated for dnsdist inside the same transaction; `accounts.lua` goes away. Prerequisite: `node:sqlite` is still a release candidate — check it on mini first (`node --version`, `node -e "require('node:sqlite')"`; expect no warning — report "Could not be verified").

Implementation tasks, each its own Planned task:

- **(a) store + write path** — **done** 2026-11-19, commit `implement sqlite store and data-import command` (`faa20a2`), owner server test passed — schema (accounts, users, profiles, limits, debug expiries), import tool from the current Lua files, renderer producing the three `.lua` files. A generated `.lua` is validated before it replaces the old one and the replace is atomic (temp + rename) — dnsdist silently keeps old data on a failed load (`dnsdist.conf:27-30`). Locking via `BEGIN IMMEDIATE` + timeout. First run on mini is a dry run: byte-compare rendered output against the real files before anything is written.
- **(b) readers, writers, backups** — split approved by owner 2026-11-19 into three tasks (backups first so account data is never without a backup when it moves into the database):
  - **(b1) backups + snapshot** — **done** 2026-11-19, commit `add sqlite snapshot to infra backups` — `backup-infra` gains a consistent `node:sqlite` `backup()` snapshot of `/var/lib/nxd/data.sqlite` as `state/data.sqlite` in the archive (both manual and `backup-disk` auto paths); `restore-test` verifies it opens with all five store tables (absent in older backups → INFO).
  - **(b2) writers → DB** — the writers move to the database, each in one BEGIN IMMEDIATE transaction; the Lua line-surgery code and `accounts.lua` are deleted; every data write is logged to `/var/lib/admin-audit/data.log` (who, what, when) — owner decision (report Q4). Owner-approved split 2026-11-19 into four tasks, in this order:
    - **(b2-1) limits + audit** — **done** 2026-11-19, commit `move limits writer to sqlite store with data audit log` (`dde1fa2`), owner server test passed — `limits` DB-authoritative, `limits.lua` generated; the `writeStore` path (transaction → audit → scoped publish) and `/var/lib/admin-audit/data.log` landed here.
    - **(b2-2) accounts** — **done** 2026-11-20, commit `move accounts writer to sqlite store` (`9de0ee4`), owner server tests passed — `accounts` DB-authoritative in `/var/lib/nxd/data.sqlite`; `accounts.lua` retired to parser-fixture text, `data-import` preserves store accounts and never reads it.
    - **(b2-3) users/profiles** — **done** 2026-11-20, commit `move users/profiles writers to sqlite store` (`46fc0ea`), owner server tests passed — `users`/`profiles` DB-authoritative; `users.lua` generated like `limits.lua`; every profile write is one audited `writeStore` transaction.
    - **(b2-4) debug + cleanup** — **done** 2026-11-20, commit `move debug_expiries writer to sqlite store` (`700ea7f`), owner server tests passed — `debug_expiries` DB-authoritative; `debug.lua` generated; the last Lua line-surgery writer removed (`users.lua`, `limits.lua`, `debug.lua` all store-generated; `safesearch.lua` stays cron-made; `debug-log`/`getDebugState` stay file readers until b3).
  - **(b3) readers → DB** — **done** 2026-11-20, split b3-1/b3-2/b3-3 (`c6ca39b`, `2eda9aa`, `8c62bb9`), owner server tests passed — all command-facing readers read the store (the store render where a `.lua` text is needed); file-check dropped the three store-generated `data/*.lua` (`safesearch.lua` stays); `check` warns `lua-drift` when a generated file differs from the store render, `data-import republish` regenerates them.
- **(c) docs** — **done** 2026-11-20, commit `document sqlite store and restore in owner docs` (`4c4a25c`) — owner docs (data model, recovery — Finnish).
- **(d) explain-project overview round** — **done** 2026-11-20 — the owner has seen the finished SQLite state.

## 2b. Target architecture

**Model: SWE-2 Flash Max** — decision `docs/plans/decisions/2026-11-20-target-architecture.md` (2026-11-20: option 3 without the shadow run; the owner's answers are recorded there).

- Control plane, one machine: SQLite is the only source of truth; commands and later the API write only there. A list fetcher and generator produce a versioned publish bundle (`blocklist.cdb`, `users.cdb`, small config files).
- DNS nodes 1..N — dnsdist + unbound, read-only: pull the bundle over WireGuard, switch to it atomically, report their version; `check` shows nodes that lag.
- Pi-hole removed. Blocklists live in `blocklist.cdb` with a category set per domain — a name keeps every category of every list it is on; `threat` hits are blocked and logged, the other categories blocked without logging. Users (DoH path or DoT name → user record) and their own domains live in `users.cdb` — one lookup mechanism. SQLite keeps only list URL, category and update status, not blocklist contents.
- Dropping Pi-hole also drops the ECS address mapping: 8,382 users (33 × 254) over the lifetime — `nextUserEcsXY` hands out the highest number + 1, so deleting the newest user frees its number again (moot once ECS goes) — 254 profiles per user.
- dnsdist from the start: native rules where possible (CDB lookups run outside the shared Lua lock — each CDB file has its own lock), per-thread Lua (FFI) for the DoH-path/SNI read and the rule checks on the record, one short shared-Lua step for rate limits and counters. A blocklist suffix lookup stops at the first match, so "this name" and "this name and below" need two lookups; the automatic CDB reload only loads a newer file, so a rollback calls `reload()` explicitly. The per-query Lua is rewritten anyway when blocking moves off Pi-hole; no per-thread copies of large tables.
- Home = both roles on one machine, same design.
- Debugging: `debug-user` logs the block reason (threat, ads, own); `why` reads the same CDB files dnsdist uses instead of the Pi-hole API/database, so its answer cannot differ; new `inspect` command shows one user's record from `users.cdb`.
- New code is only the list fetcher and CDB generator, tested with list files in, one CDB file out.
- Decide — done 2026-11-20 in the decision doc: bundle format and atomic switch; CDB key formats and update cycle; cross-thread shared state — rate limits must stay accurate when a user's connections land on different threads, plus daily stats, limit-hit counters and the debug log (dnsdist shared counters vs per-thread counters summed); migration off Pi-hole (incl. `why` and own domains); whether DoH goes straight to dnsdist (it can terminate DoH itself) with Caddy keeping certificates and other sites.
- Measure: right after the switch at home — memory and time per query with the current lists (HaGeZi Pro, TIF, OISD big, own domains); before the VPS move (item 8) — the load test: concurrent DoH/DoT connections and queries per second on 2–4 vCPU (e.g. flamethrower or dnsperf); memory and CPU per component.
- Scaling: DNS capacity by adding nodes (item 8); the control plane stays on SQLite while writes are rare — PostgreSQL only if several machines must write, so all DB access stays in `core/store`; DNS nodes never write data; per-node stats and threat hits are collected to the control plane under a per-host folder.
- Replaces the item 3 Pi-hole SQL vs REST question.
- Implementation follows the decision doc on the default worker, before items 4d and 4e, so the final base check and the item 5 round cover the new architecture. Stage A is split (owner-approved 2026-11-20) into five tasks, in this order — the dnsdist test config comes first because the generator's key layout and reload design depend on the verified behaviors:
  - **A1 — dnsdist test config** — **done** 2026-11-20, commit `add cdb writer and dnsdist behavior test config` (`a4f2eca`), owner server test passed — a small config proving the first-match suffix lookup, the explicit reload of an older file and a bad file turning into misses.
  - **A2 — own-domain rules into SQLite** — **done** 2026-11-20, commits `add own-domain sqlite mirror and gravity import` (`9f9b795`) + `fix own-domains-import field separator protocol` (`5e2dc24`), owner server test passed — `own_domains` + `lists` tables; `gravity.db` import of own rules and Pi-hole UI admin rules with their reasons; `allow-domain`/`deny-domain`/`del-domain` write both stores; Pi-hole stays the only blocker.
  - **A3 — list fetcher** — **done** 2026-11-20, commit `add blocklist catalog, import and fetcher` (`c1eb009`), owner server test passed — `LIST_SOURCES` catalog (15 urls → 8 categories) + `lists-import` (`adlist` ∩ catalog → `lists` table); `lists-update` downloads all 15 to `/var/lib/nxd/lists/` 4×/day (cron :50 after `pihole -g`), last good file kept on fail/empty fetched list/>50 % shrink (empty `file://` is legitimate); `check`/`details` show ` · fetch ok/total` + `lists` warns failed/stale/empty-table; Pi-hole stays the only blocker.
  - **A4 — CDB generator**: `blocklist.cdb` + `users.cdb`, the shared TypeScript CDB reader/writer and the versioned bundle folder; list files in, one CDB file out — **done** 2026-11-20, commit `add versioned cdb bundle for blocklist and users` (`281932a`), owner server test passed — versioned `/var/lib/nxd/bundle/v<n>/` publisher (MANIFEST sha256, atomic `current` flip, keep-3, read-back verify); `blocklist.cdb` rebuilt by `lists-update` 4×/day and `bundle-build`, `users.cdb` by every store write and `data-import republish`; Pi-hole stays the only blocker.
  - **A5 — `why`/`inspect` on the CDB files** — **done** 2026-11-21, commit `add inspect and cdb-backed why` (`f56317c`), owner server test passed — `why` reads `users.cdb`/`blocklist.cdb` via `currentCdb` + shared `core/cdb/decide.ts` (live DoT `dig` + SafeSearch kept, Pi-hole API `search` removed); new `inspect <user> [profile]` prints the `users.cdb` records; Pi-hole stays the only blocker.
  - Across A1–A5: Pi-hole stays the only blocker until stage C; each task ships and deploys on its own; one shared CDB reader so the generator and its readers cannot disagree.
  - **Compare script (before stage C)** — **done** 2026-11-21, commits `a0d12f9`+`57d28ec`+`c8d7df3`, owner server runs passed — `bundle-compare` (sample of every list + all own rules, Pi-hole `dig` vs CDB `domainDecision` per profile): every difference explained or fixed. Fixed: `ads` profile was `{ads,threat}` identical to `default` → ads-only; `mask.icloud*` moved into `fi-kids.txt` (kids-only via `adult` cat). Explained/accepted: admin denies are `service` rows = all profiles while Pi-hole group-scopes them (Pi-hole links left as-is); CNAME-target blocking is Pi-hole uncloaking — stage C implements it per the decision doc; SERVFAIL/timeouts are upstream resolution failures.
  - **Stage C — switch and removal** (owner-approved split 2026-11-21 into C1 + C2; the owner test window is a few hours, not a day — the scheduled jobs are run manually, not waited for):
    - **C1 — the switch** — **done** 2026-11-21, commit `switch dns answering to dnsdist cdb bundle` (`2264719`), owner server tests passed: `config.cdb` joins the bundle (SafeSearch addresses, the `_ip` limit); `dnsdist.conf` rewritten to block and forward straight to unbound per the decision's rule chain (per-thread FFI → native CDB lookups → short shared-Lua counters/buckets, CNAME-target check on responses); dnsdist answers LAN + VPN on port 53 with one fixed profile per address range; the `mini`/`pi.hole`/`*.lan` host names move off Pi-hole; the `pihole -g` cron line goes. Owner order: router DHCP on + `192.168.0.99` reserved → stop Pi-hole → deploy → a few hours of tests on the new path while Pi-hole stays installed.
    - **C2 — the removal** (starts only after the C1 window passes; owner-approved split 2026-11-21 into three tasks, each its own plan/review/commit/deploy): `core/pihole/*`, the gravity check, `sync-pihole-clients`, `who-ecs`, `bundle-compare`, the ECS column and allocation, Teleporter in backups and `restore-test`, Pi-hole in `update-check` and `check`, `server/pihole/settings`, the generated `data/*.lua` machinery dnsdist no longer reads; domain writes become store-only; owner uninstalls Pi-hole on mini; KI + owner docs.
      - **C2-1 — Pi-hole code out, writes store-only** — **done** 2026-11-21, commit `remove the pihole application path` (`2118781`), owner server tests passed: the lifecycles and own-domain commands stop calling `piApi`/`clientGroups`/gravity dual-writes/`reloadLists`; the own-domain store logic moves out of `core/pihole/`; `core/pihole/` (7 files) deleted; dead commands `who-ecs`, `sync-pihole-clients`, `own-domains-import`, `lists-import`, `bundle-compare` removed — restores `allow-domain`/`deny-domain`/`del-domain`/`show-domains` (broken since the C1 switch).
      - **C2-2 — ECS + generated `.lua` machinery out** — **done** 2026-11-21, commit `remove the ecs scheme and generated lua pipeline` (`2a9d054`), owner server tests passed: the `ecs` column and allocation, `nextUserEcsXY`, `parseEcsAddress`, model fields, output columns and `users.cdb` `profileNo` go; the `users/limits/debug.lua` render/parse/publish/lua-drift machinery goes (`safesearch.lua` stays — it feeds `config.cdb`); `data-import` removed (republish duplicates `bundle-build`).
      - **C2-3 — ops cleanup + uninstall** — **done** 2026-11-22, commit `remove the pihole ops paths` (`8139900`), owner server verified: `check`/`details`/`status`/`gravity.ts`, `update-check`, Teleporter in `backup-infra`/`backup-disk`/`restore-test`, `deploy.ts` `gravity`/`pihole-config` actions + settings validator, `server/pihole/settings` + manifest row + header, `server/links` leftovers, dnsdist.conf comments; owner deployed, `check` went green (`Services OK (3/3)`), then uninstalled Pi-hole on mini (`apt purge` + residual dirs removed, `file-check accept` 313 entries, final `check` all OK).
- Stage D — remote nodes (pull the bundle over WireGuard, report version, `check` shows lagging nodes): built under item 8 with the second node.

## 3. Backup-tool decision

**Model: SWE-2 Flash Max.**

After the data source (item 2) is decided — the Pi-hole SQL vs REST question moved to the Target architecture item (2b), which removes Pi-hole:

- **Backup tool: custom vs restic/borg** (second report #12) — **decided 2026-11-22: keep the custom tar|age pipeline** — restic/borg rejected (symmetric-only encryption — no fit for the deployed age-recipient asymmetric model; borg2's cloud storage still beta); the custom format is already verified by `restore-test.ts`. Shipped as the unified `backup` command — `backup-infra` + `backup-disk` merged into `core/system/backup.ts` + `commands/system/backup.ts`, the manual gpg mode and the `manual-backup` check removed, systemd units renamed `backup.*`. The encrypted cloud upload stays under item 4 #5.

## 4. Remaining class A — can run on mini

**Model: SWE-2 Flash Max** — fixes and the four decision candidates alike.

Owner-approved split 2026-11-22 into tasks, in this order — #5 and Monitoring stay parked for the VPS, #6 tagging is a no-plan git step, the decision candidates stay decision reports:

- **4a small fixes** — #8 + #9, one plan (`Size: small`) — **done** 2026-11-22, commit `share deploy exit codes and print full stats counts` (`03b3c02`), owner server tests passed.
- **4b Caddy egress allowlist** — #4 — **done** 2026-11-22, commit `add caddy egress allowlist` (`0ac62fb`), owner server tests passed.
- **4f DoH straight to dnsdist** — added by owner 2026-11-22, runs between 4b and 4c: pull forward the deferred "DoH: keep Caddy in front" question (`docs/plans/decisions/2026-11-20-target-architecture.md`, decided "decide again at the item 8 load balancer") — dnsdist terminates DoH itself on the synced wildcard cert so DoH and DoT end TLS at the same component. Caddy terminating DoT instead is a dead end: decrypted DoT is raw DNS/TCP and the SNI credential cannot reach dnsdist. The plan must settle: DoH needs its own name/address — 443 on `dns.nxd.fi` is shared with the public page and profile downloads → new name or dedicated address, and client profiles carry DoH URLs → re-issued profiles; the secret-path credential moves from `X-Orig-Path` to what dnsdist reads directly; which Caddy-side behaviors are replaced or lost (silent abort on unknown paths, GET/POST-only + 64 KB body cap, `?dns=` access-log scrubbing, h3). **done** 2026-11-22, commits `9a17df8` (move DoH termination to dnsdist) + `336d86a` (fix DoH probes for http2-only dnsdist), plus a same-day production fix: Apple clients (iOS DNSSettings profiles, macOS `.mobileconfig`) ignore the `:8443` in the DoH ServerURL and always dial `:443` — `server/caddy/Caddyfile`'s `*.{$DOMAIN}` `/dns-query` route (GET/POST only, 64 KB body cap, h2 `reverse_proxy` to `https://127.0.0.1:8443`, `tls_server_name` = client SNI, `keepalive off` for a fresh upstream dial per request) carries the profile path while direct `:8443` clients are unchanged; later the same day `dohUrl(sni)` dropped `:8443` entirely — the generated profile URL is the portless `https://<sni>/dns-query`, so ALL profile clients use the `:443` route and `:8443` remains only for explicit-port clients; dnsdist stays the DNS decision engine on both paths, the wildcard site has no `log` block, and per-IP rate-limit aggregation is unchanged in effect (proxied source `127.0.0.1`, the pre-4f `:8053` hop's shape). Details: `docs/plans/decisions/2026-11-20-target-architecture.md` addendum + `docs/work-log.md` 2026-11-22 15:15.
- **4c fallback resolver** — decided 2026-11-22: DNS4EU `86.54.11.1` (`protective.joindns4.eu` — DNS4EU public service run by Whalebone s.r.o., Czech Republic; GDPR-focused EU service; the `protective` variant also blocks malicious domains; queries are visible to the operator during a fallback window). Owner narrowed the service's published pair `86.54.11.1`/`86.54.11.201` to the single `86.54.11.1` the same day. **done** 2026-11-22, commits `e0deb6d` (fall back to dns4eu when unbound is down) + `138b1c0` (add edns opt to the dot-test probe query) + `e7eadcc` (fix local-ptr to local-data-ptr in unbound local-names), owner server tests passed; found en route: DNS4EU's TCP service drops EDNS-less queries (real clients send EDNS — the check probe now does too), and the C1 `local-names.conf` had the invalid `local-ptr` keyword that blocked unbound's restart.
- **Remove the `service` own-domain level** — **done** 2026-11-22, commit `1240cc2`, owner server runs passed — `own_domains` keeps account/user/profile levels only; the four domain commands dropped the `service` target and `service`/`*_service` became valid user names; the 14 production `service` rows were deleted on mini before deploy while `del-domain service` still existed on the old build.

Small fixes:

- **#8 `execCode` copies in `deploy.ts`** — **done** 2026-11-22, commit `share deploy exit codes and print full stats counts` (`03b3c02`), owner server tests passed — `server/deploy.ts:372` and `:730-733` re-type the `code ?? 128+signo` formula instead of importing `execCode` (or a `{code, signal}`-shaped variant). The `core/system/backup-disk.ts` copy was folded in step 5b-1. (first report #3)
- **#9 `awkG6` → `String(n)` for stats.json** — **done** 2026-11-22, commit `share deploy exit codes and print full stats counts` (`03b3c02`), owner server tests passed — `core/pure/format.ts:125-153` emulates awk `%.6g`, losing precision above 6 digits (`1234567` → `1.23457e+06`); only callers are `core/system/public-stats.ts:50,55`. Changes a machine-read format pinned byte-identical by the core/commands decision (both forms parse identically in JS) — owner approved 2026-11-22. (first report #9)

Server-side items:

- **#4 Caddy outbound owner-match rule** — **done** 2026-11-22, commit `add caddy egress allowlist` (`0ac62fb`), owner server tests passed — extend the `_dnsdist` pattern (`server/ufw/before.rules:39-40` and IPv6 twin `server/ufw/before6.rules:35-36`, LOG + REJECT) to Caddy's user with an egress allowlist: Caddy needs outbound for ACME DNS-01 via the OVH API (`docs/ki/server/03-security-and-networking.md:69-72`), Let's Encrypt and DNS, so a blanket reject breaks renewals. Caddy's uid is not set in the repo (distro unit default — confirm on mini).
- **#5 Cloud backup target** — LETS DO THIS WHEN VPS CONFIRMED. encrypted (age) upload of backups to cloud storage; provider is the owner's choice. Needed after the move anyway (a VPS has no USB disk) and protects the current server now. Implementation depends on the backup-tool decision in item 3. (`docs/ki/server/04-operations-and-deploy.md:109`; `docs/manual/05-recovery.md:25`)
- **#6 Release tagging** — tag tested `main` commits (e.g. `v1.4`) so the VPS deploy rule has tags to accept; `deploy <commit|tag>` already exists. No code.
- **Fallback resolver** — dnsdist uses it only when the resolver behind it does not answer, so clients keep working. Can be done before the Target architecture (today it covers Pi-hole failing, blocking off); after Pi-hole is removed, blocking stays on during fallback because dnsdist blocks before forwarding. Resolver decided 2026-11-22 — DNS4EU `86.54.11.1`, see 4c above; `check` warns loudly while the fallback is in use. **done** 2026-11-22 (4c).
- **Monitoring** — LETS DO THIS WHEN VPS CONFIRMED. external uptime check of DoH and DoT that alerts to the phone (also the external monitor item 8 #8 needs); load and error metrics from dnsdist's built-in metrics endpoint (not public).

Decision candidates (each needs its own decision report before acting):

- **file-check snapshot pipeline** (first report D1) — `core/checks/files.ts:33-59` builds the watched-dirs snapshot through `find -print0 | xargs -0 sha256sum | awk` plus a second `find -printf` for symlinks; simpler: one in-process `node:fs` walk + `node:crypto` SHA-256 + `readlink`, same output text. A decision, not a direct fix, because file-check is the security-sensitive drift tool: find's traversal semantics (`-xdev`, ordering, error tolerance) must be matched exactly; tests pin the snapshot text.
- **Cron vs systemd timers** (second report #13) — **decided 2026-11-22: one mechanism, cron** — `backup` moved to `/etc/cron.d/nxd` (`30 3 * * *`, output → `/var/log/backup.log`); `backup.timer`/`backup.service` deleted — 10 cron jobs, no custom systemd timers. Accepted losses: no `Persistent=` catch-up (the `backup` warning covers a >36 h gap) and no journald capture for the run.
- **Status/metrics file formats** (second report #14) — five bespoke formats (admin-audit status files, `/var/lib/nxd-updates/status`, `/var/lib/nxd-stats/*.stats` written by dnsdist Lua, `/run/dnsdist/ratelimit.stats`, `/run/nxd-public/stats.json`), each parsed by its own reader; a single status schema or node_exporter-style textfile would unify — the privacy design (counts only) is a real constraint.

## 4d. Final base check before the API

**Model: Fusion** — report only to `.agents/reports/`; a SWE-2 Flash Max session reviews it, moves it into place and commits.

`scan-workarounds` over the whole repo on the finished base. Besides the usual checks: does every command follow the core/commands shape (`docs/plans/decisions/2026-11-17-core-commands.md`), are names, errors and file layout consistent, and is anything harder to understand than it needs to be. Report only where a simpler or more uniform way exists — no style preferences. Findings that need a choice between options become decision-report candidates.

**done** 2026-11-22 — report `.agents/reports/workarounds-2026-11-22-base-check.md` (reviewed, moved into place here; report-only, no code changed). Findings W1–W23 and the five choices D1–D5; tasks below carry the report's P1–P6 names. **Model: SWE-2 Flash Max** for every task.

Owner decisions 2026-11-22:

- **D1 job health — decided: shared job-status record** — every cron job reports last ok / last error through one mechanism (one format, one place) and `check` shows one `Jobs` row warning on stale or failed runs; covers `safesearch-update`, `lists-update` bundle build, `public-stats`, `trim-stats` (also give `trim-stats` a redirect) and the dnsdist bundle-reload signal (W18/W19).
- **D2 SafeSearch data home — decided: store table** — `safesearch-update` writes the resolved addresses to a store table; `bundle-build` and `why` read it there; the `safesearch.lua` file + render/parse pair go away (W8).
- **D3 exit codes — decided: exit 1 everywhere** — every non-zero exit goes through `runMain` (`NxdError('failed')` after the per-row lines); drop `backup`'s 2 and `restore-test`'s usage 2. Owner to confirm no own script reads the 2s (W2/W5). Fold `update-check`'s exit-code return into P1.
- **D4 deploy post-copy failures — decided: next deploy reruns them** — a failed post-copy action is recorded as pending so the next `deploy` reruns it + the links step (W22).
- **D5 deleted-file line cites — decided: remove** — strip the 432 `(X.sh:NN)`-style cites to deleted scripts; keep the comments that explain behavior (W13).

Tasks — these run next, before items 4e/5/7, in this order (owner 2026-11-22; each its own Planned task; item 4e's infra scan follows them so it covers the finished base):

- **P1 — finish the command shape** — **done** 2026-11-23, commit `622d602` — `checkUpdates` stops returning an exit code + `delegation.test.ts` goes (W1); usage via `NxdError('usage')` in the five commands (W2); shared formatters to `core/pure/format.ts`, `colorDebugLine` into `debug-log` (W3); small duplicates (W11).
- **P4 — hidden-error fixes** — **done** 2026-11-23, commit `f5623b1` — bundle version only after a good reload (W19), `ss` probes don't fake OK (W20), `stream()` reports spawn failures (W21), `ownStoreDrop` takes `{level,target}` (W10), deploy `caddy adapt` env matches the service (W23).
- **P5 — stale text and dead code** — **done** 2026-11-23, commit `224affe`, owner server tests passed — W14 list (stale comments, `commands` text, `bin.free`/`bin.grep`, `grepHandler`, dead exports, `EXPECTED` trimmed to the owner's `ss` output — `check` now warns on a listener at 8080/5399/67/123/5353, `parseAccountRows` fixtures → literals) + the `dns/deploy.sh` re-exec branch dropped in `server/deploy.ts` (pre-S11 checkouts fail `no deploy script in checkout`).
- **P3 — shared check collectors** — **done** 2026-11-23, commit `72fef74`, owner server tests passed — `check`/`details` share collectors (W6), one `wildcardCrt` (W7), one `ratelimit.stats` parser (W9), `getWhy` returns data (W3), `checkFiles` readers use the existing `kind` field instead of parsing `text` (report part 6).
- **P2 — concept names for `core/system/`** — **done** 2026-11-23, commit `7d642d6`, owner server tests passed (`deploy` → `7d642d6`, `check` all OK) — renamed the 14 command-named `system/` modules + `core/checks/{why,inspect}` → `domain.ts`/`profile.ts` (W4); bundle publishers → `core/store/publish.ts`, `sync-dnsdist-cert` → `core/dnsdist/dnsdist.ts`, `lists-update` → `core/lists/fetch.ts`, non-check helpers out of `probes.ts` → `dnsdist/{certs,doh}`, `runtime/fsx`, `system/{caddy,updates}` (report part 6).
- **P6 — server config** — **done** 2026-11-23, commit `59f1bcc`, owner server tests passed (`deploy` → `59f1bcc`, `check` all OK) — `server/unbound/pi-hole.conf` → `resolver.conf` (W16, rename rode along in `735aedc`), dnsdist apt key committed + manifest row, dead `dnsproxy` backup exclude dropped.
- **Server checks — done 2026-11-23, owner-run on mini** (report "Server checks" list): `ss -tulnH` → P5's `EXPECTED` port list — udp: 53 on 10.233.34.1/192.168.0.99/127.0.0.1, 443, 51820, 5335 (lo); tcp: 22, 53 on the same three, 80, 443, 853, 5335/8053/8853 (lo); `/usr/local/bin/dnsproxy` → gone, so P6 drops the dead backup exclude; exit-code-2 readers → none (cron + `~/bin`/`~/scripts`/`~/.local/bin`/`/usr/local/bin` scans empty), D3 confirmed; cron mail → no MTA installed, `/var/mail` empty — `trim-stats` output goes nowhere, D1 confirmed needed; `node:sqlite` on Node v26.13.1 → `DatabaseSync`/`StatementSync`/`backup` exported, no warning; deploy rollback reach → owner decided **drop** the `dns/deploy.sh` branch (folded into P5).
- **P7 — `profiles.path`** — decided 2026-11-22: drop the column like `ecs` (W15, option b). **done** 2026-11-23, commit `d6cb934`, owner server tests passed (`deploy` → `d6cb934`, `check` all OK, `pragma_table_info` shows no `path`/`ecs`) — column out of schema/row code, `add-profile` stops generating the token, `openStore` drops it one-way on first open.
- **D1 — shared job-status record** — **done** 2026-11-23, commit `cdd3e46`, owner server tests passed (`deploy` → `cdd3e46`, `check` shows `Jobs · fail lists-update` on a real rejected feed — the live fail path) — decided (W18/W19): one mechanism every cron job reports through + one `check` `Jobs` row; covers `safesearch-update`, `lists-update` bundle build, `public-stats`, `trim-stats` + the dnsdist bundle-reload signal.
- **D2 — safesearch to store table** — **done** 2026-11-23, commit `2c7763b`, owner server tests passed (`deploy` → `2c7763b`, `safesearch-update` printed `updated`, table holds the four targets, `check` all OK, SafeSearch forced on a kids-profile search) — decided (W8): `safesearch-update` writes the store table; `bundle-build`/`why` read it; `safesearch.lua` + render/parse out.
- **D4 — deploy pending actions** — **done** 2026-11-23, commit `ba933e5`, owner server tests passed (6/6 on mini: `deploy` → `ba933e5`, a hand-made `pending` file listed by `deploy status`, rerun and deleted, `check` all OK) — decided (W22): record failed post-copy actions as pending; next `deploy` reruns them + the links step.
- **D3 — exit 1 everywhere** — **done** 2026-11-23, commit `10aa6da`, owner server tests passed (`deploy` → `10aa6da`, `file-check` `Files · OK`, `lists-update` `14/14 ok` exit 0, `check` all OK) — decided (W2/W5): every non-zero exit goes through `runMain` (`NxdError('failed')` after per-row lines); `backup` lost its 2, `restore-test` its usage 2; the same rule folded the non-thrown failure `return`s (`lists-update` partial + empty, `update-caddy` failed, `file-check` no-baseline, `del-user` stopped, `update-all-profiles` partial, `restore-test` early + failing checks — eight paths now throw; confirm-cancel/EOF `return 1`s, `debug-log`'s tail-code passthrough and standalone `collect-evidence.mts` keep theirs). Confirmed 2026-11-23: no script reads the 2s.
- **D5 — remove deleted-file line cites** — **done** 2026-11-23, commit `92d3b9a`, no server test (comment-only) — decided (W13): strip the 432 `(X.sh:NN)`-style cites in `core/`/`commands/`/`server/deploy.ts`; keep the comments that explain behavior.

## 4e. Infra scan before the API

**Model: SWE-2 Flash Max** — `scan-infra` over the repo, after the base check.

**done** 2026-11-23 — report `.agents/reports/security-scan-findings.md`: 16 findings (0 critical / 0 high / 5 medium / 11 low) + 11 informational notes, every file:line cite verified against the code (one nit: `nxd_doh.mobileconfig` lives in six places, not three). **Model: SWE-2 Flash Max** for every fix task.

Owner decisions 2026-11-23:

- **Caddy access log** — decided: mask — extend the `format filter` so the `p-<hex>` profile-download path is not stored.
- **LAN IPv6** — decided: no public IPv6 on the LAN — keep `before6.rules` as is, add a comment stating the intent.
- **admin-audit USB mirror** — keep (agent recommendation: the USB stays owner-held, the same logs sit inside the encrypted archive, and the plain copy exists so they can be read without the key) — owner to confirm.
- **Accepted, not fixed**: the `[DOT-REAL]` loopback LOG is intentionally unthrottled (`live` reads it; volume bounded by journald); the UDP `ESTABLISHED,INVALID` accept before the owner REJECTs is a documented residual hole (narrowing could break conntrack-lost replies); `isShellArgv0` is basename-only on purpose (documented; no live `allowShell` callers).

Tasks — each its own Planned task, in this order (each ships, tests and rolls back on its own):

- **S1 deploy fixes** — `server/deploy.ts`: a manifest `after` value outside the vocabulary fails the deploy loudly, the pending file is written before the copy loop, rollback deletes files/dirs the deploy added, `parseLinks` skips `#` comments, an unknown action in `pending` throws instead of being skipped.
- **S2 bundle fixes** — `core/cdb/bundle.ts` + `server/dnsdist/dnsdist.conf`: serialize publishes (a lock around the publish), `loadedVersion` set only when all three reloads succeed, carried files re-hashed for the manifest.
- **S3 small code fixes** — qps `> 0xffffffff` rejected, `tag_name` pattern check, `updateProfile` `dl` format guard, `validDomain` TLD/253-char tighten, blocklist download size cap, `collect-evidence` exclusive output create, `live` control-char strip, audit `actor`/`what` `[\r\n]` strip, shared `nxd_doh.mobileconfig` const (6 places: `mobileconfig.ts`, `status-page.ts`, `format.ts`, `show-profile.ts`, `probes.ts`, `Caddyfile`) + Repo-checklist line.
- **S4 server config** — Caddy access-log mask + `nosniff` on `@prof`, `dnsdist-21.list` https, systemd sandboxing drop-ins (needs the `systemctl cat` output below first), `.gitignore` `*.env` + `!server/config.env`, `before6.rules` intent comment.
- **Server checks before S4** — owner runs on mini, results feed S4 or new findings: `systemctl cat caddy.service dnsdist.service` (packaged sandboxing?), `sshd -T | grep -Ei 'forwarding|allowusers|maxauth|permitemptypasswords'`, `unbound-checkconf -o auto-trust-anchor-file` + `ls -l /var/lib/unbound/root.key`, `ls -l /etc/caddy/ovh.env /etc/ovh-dynhost.env`.

## 5. explain-project and test-me round on the finished base

**Model: SWE-2 Flash Max.**

After item 4e: explain project features (regenerate the feature list), onboard me (guided tour of the new architecture), then a test-me round.

## 6. Deepen malicious site detection — automatic zero-day scam detection

**Model: SWE-2 Flash Max.** — after item 5 (first onboard tour); the decision report settles what it needs from the later items.

For an actual R&D funding application: the development plan must show how the system automatically detects and validates zero-day scam sites (e.g. banking scams) without human effort, and the reporting channel must not let competitors use it to block each other's sites — a report needs validation before it reaches a blocklist. Possibly via the Devin API (agent-driven site inspection) — open question. Extends the report-site pipeline (item 7 notes, B2B Phase 2). First step is a decision report on the detection/validation mechanism.

## 7. API v1 + Angular frontend

**Model: SWE-2 Flash Max.**

Plan: `docs/plans/api-v1.md` — Node 26 + Fastify + TypeScript API (`api/`), Angular user app (`clients/user/`), SQLite for login data, phases 0–5, security checklist. Built and tested on the home server; stays closed (WireGuard/LAN) until the legal gates below are done. Open questions live in the plan (sign-in method, outgoing email, build host). "Admin app later" per the plan.

Data-source notes (decision `docs/plans/decisions/2026-11-19-data-source.md`, option 3; owner questions answered 2026-11-19): the DNS data lives in its own root-only SQLite store, written only through `api-ctl.ts`; the login database stays separate and owned by the API user — two databases confirmed. File-check stops watching the generated `data/*.lua` files as part of option 3's implementation (roadmap item 2 task b); `check` verifies each generated file matches the database and every data write is logged to `/var/lib/admin-audit/` (who, what, when).

Data model from day one: an optional partner level above accounts (partner → account/company → user → profile), e.g. a nullable partner reference on accounts; home use and direct customers are unchanged. Login roles follow the same levels (partner admin sees its accounts, company admin its own account) and every API request is scoped by role. The partner panel in the UI comes later, when a partner needs it.

After API v1 (parked, recorded so nothing is lost — work-log 2026-11-09):

- Public page, test-a-domain: answer blocked/allowed per public profile + list name (like `why`), never the IP — strict input validation, rate limits, no logging, caching; Pi-hole v6 API search could be the base (not checked).
- Public page, report-a-domain: spam protection, rate limits, review queue, never auto-block, privacy text for reporter data (mailto flow exists since 2026-11-09).
- Per-profile stats beyond 90 days as monthly totals (idea tied to app.nxd.fi/Pro; privacy text updated at the same time).
- Pro subscription "coming soon" note on the page only once decided; needs a business, payments, privacy text.
- Add `api`/`frontend` (app) DNS domains when implemented (`docs/work-log-archive/2026-10.md:126`).

## 8. Re-scan, then VPS move (class B)

- **Re-scan** — `scan-workarounds` after the API phase and once more right before the move (the backlog's re-scan rule); run it twice to compare: **Fusion** (as defined in the model tags) and **Flash Max** alone.
- **Pre-move infra scan** — first update `docs/ki/conventions.md` → Threat model for the VPS and the API, then `scan-infra`; **Model: Fusion**, report only (a SWE-2 Flash Max session reviews it and moves it into place).
- **VPS move** — **Model: SWE-2 Flash Max**; everything that truly needs the VPS. Two servers are required for B2B availability.

  **Decisions before building**:

  - Client failover: the first candidate is the provider's managed load balancer in TCP passthrough; the alternative is DNS failover with health checks. Test each platform when a server is down (Apple profile, Android Private DNS, Windows, browsers).
  - Load balancer: TLS ends on our servers (the DoH/DoT credential name never reaches it), PROXY protocol so dnsdist sees client IPs, the balancer itself is redundant.
  - Provider choice: built-in DDoS protection is a requirement (the host firewall cannot stop volumetric floods). Both nodes in the EU, in different datacenters (ideally different providers).
  - Per-source connection limits (now 200 per IP) must be sized for offices with many devices behind one NAT address, or customer IPs allowed separately.
  - Certificates: each node gets its own, or the control plane distributes them; decide where the DNS API token lives.
  - Rate limits are per node; accept or adjust.
  - Capacity: load test per node before selling.
  - Roles, sync and stats: stage D of the Target architecture (2b) — remote nodes pull the bundle over WireGuard and report their version; `check` shows lagging nodes (decision `docs/plans/decisions/2026-11-20-target-architecture.md`).

1. **Public page → root `nxd.fi`, DNS stays `dns.nxd.fi`, absolute profile download links, drop DynHost** — needs the VPS's static IP and the domain/cert/DNS changes at the new host. Procedure `docs/manual/02-reference.md:433`; pre-opening gate `docs/plans/legal-checklist.md:25,54`.
2. **Per-host settings file** — move host-specific values (domain e.g. a test subdomain vs `dns.nxd.fi`, DynHost on/off, IPs) out of hard-coded script values into a per-host file outside the repo; `ovh-dyn.ts` `hostname=dns.nxd.fi` is the known case. Domain-change procedure `docs/manual/02-reference.md:397`.
3. **Test-server setup** — home mini stays as the test server, VPS becomes production (commit → `deploy`+`check` on home → same commit on VPS); own test subdomain + cert, same Debian on both, test server closed/outside NIS2. Uses item 8.2.
4. **Versioning enforcement** — on production `deploy` accepts only a tag; rollback = deploy the previous tag.
5. **Home network on modem DHCP DNS** — decided 2026-11-20 via the Target architecture LAN answer (2b question 2, option b): the router takes over DHCP and hands out mini as the DNS server; mini's `192.168.0.99` is reserved in the router (or set static on mini) before Pi-hole's DHCP stops. Implemented in 2b stage C — no longer an item-8 task.
6. **Full restore test during the move** — a live restore onto the VPS doubles as the NIS2 restore test; content-level checks already pass (`restore-test.ts` on the Mac).
7. **Move rehearsal on an hourly-billed VPS** — provision a throwaway VPS, restore from backup, run the move steps, then delete the server; doubles as item 8.6. Owner decision 2026-11-17.
8. **Status page / outage alert** — uptime and outage history monitored from outside the home (a page on the same machine dies with the outage); VPS is the planned host, an external monitor also works; doubles as the NIS2 24 h alert path (`docs/plans/legal-checklist.md:22-25,37,52,54`).

## B2B readiness — parallel owner track

Sell nxd.fi to Finnish IT support companies (MSPs) to resell: per-customer encrypted DNS (DoH/DoT) with ad/tracker/malware/scam blocking, no on-device agent. Prove demand with free pilots first; incorporate and sign contracts only when the first paying customer is close. Merged from `b2b-readiness.md` (retired 2026-11-18); one line per phase. Model: owner/SWE-2 Flash Max.

- **Phase 0 — now, owner actions only (no code)**: the feedback round below (free pilot, short emails, LinkedIn — no sales calls); success = concrete "would pay" answers; the NIS2 scope question to Kyberturvallisuuskeskus runs in parallel (`docs/plans/legal-checklist.md` §1 — Parked → legal gates; scope extended 2026-11-20 to the DNS-service-provider definition under the Cybersecurity Act 124/2025). Blocklist commercial-use terms: done, `docs/plans/legal-checklist.md` §2; re-check when a list is added (e.g. NRD lists).
- **Phase 1 — after the VPS move**: NIS2 answer → one-page pilot terms → onboard pilot accounts manually via the existing CLI (`add-account`, `add-user`, `set-quota`, `rate-limit`); status/monitoring (item 8 #8 + item 4) before or at the first pilot.
- **Feedback round before heavy investment, no sales calls**: (1) free pilot for a few small companies or families through own contacts, ~3 months in exchange for feedback; (2) short emails to IT partners with 3–4 questions in the message body and a link (no attachments): a 2-minute demo video and a demo login; (3) a LinkedIn post about the project. Demo login = its own isolated account with made-up data only, reset nightly, read-only for anything that would reach real DNS.
- **Positioning to test**: a Finnish DNS protection that reacts fast to Finnish scams and tells the user when they clicked; ad blocking, kids' profiles, own management and stats are expected basics, not the differentiator. Agentless: native encrypted-DNS profiles (Apple profile, Android Private DNS, Windows DoH) instead of an agent app — no extra software, no battery cost, deployable through the customer's existing MDM (Intune, Jamf, Apple Business Manager). To test: profile removal without MDM (recommend MDM for companies), Windows DoH with a per-user path and how to deploy it, browsers' own DoH (answer `use-application-dns.net` so Firefox uses the system DNS).
- **Product ideas to validate (strongest first)**: lookalike-domain protection — watch new domains resembling the customer's own domain (invoice and login scams) and block them for that customer; block newly registered domains (ready lists exist, e.g. HaGeZi NRD) as part of the threat category; partner panel — one view for an IT partner to manage all its customers (built on the API partner level); weekly report in Finnish (threats and ads blocked); scheduled rules for kids' profiles (e.g. social media and games off after 21) and per-service toggles, SafeSearch on kids' profiles; easy scam reporting by users, checked before reaching the list, building a Finnish threat feed; easy onboarding — QR code or one-click profile, Finnish guides for common devices and operator routers; Finnish B2B basics — e-invoice, a clear monthly price, a public status page; later: DNS filtering + managed WireGuard access in one package.
- Free tier for families and individuals (limits on users and profiles per account and on query rate), with paid tiers above it — open only after the VPS move, monitoring, self-service sign-up in the API, and the legal gates (a free public resolver is also "publicly available", `docs/plans/legal-checklist.md` §1). Sign-up needs email verification and abuse limits.
- Ad blocking breaks some services (e.g. streaming that refuses to play): per-service allow entries and the profile choice handle it; marketing names no media companies.
- **Phase 2 — after API v1** (needs `api/` + `clients/admin/`): partner panel UI (the MSP hierarchy and roles are built from day one in item 7's partner level — no Phase 2 model change); partner API — scoped account keys on `api-ctl.ts`; audit log UI (per-change history — scope against what admin-log/files.log already capture); debug log UI on `debug-user`/`debug-log` plus a "Salli tämä" → `allow-domain` button; MDM install packages for Windows/Android (iOS `.mobileconfig` exists); report-site pipeline (storage → review queue → blocklist export, never auto-block — formalizes item 7's report-a-domain bullet).
- **Privacy model**: the company admin sees only company-level daily totals — queries, blocked, threats blocked; no domains, no per-device or per-user numbers, no hourly data (with one user, finer data identifies the person and shows working times). A threat hit warns the user of that device directly (e.g. by email: blocked, change your password if you entered it); the admin sees only the count. Only the nxd-managed threat category is logged per device; customers cannot add domains to it. A company's own blocks are blocked but never reported. The UI and contract state exactly what is logged. Per-device threat hits for the admin only as a later option, after a legal check (Act on Electronic Communications Services, Act on the Protection of Privacy in Working Life).
- **Privacy defaults**: what protects people is on, what monitors people is off — threat warnings to the device's user on; company daily totals on, can be turned off; per-device threat hits for the admin off, and turning it on requires the company to confirm its employees were informed.
- **Phases 3–4 — after Phase 2**: second DNS node for HA before the first paying customer (failover decisions in item 8); pricing tiers on `set-quota`/`rate-limit` knobs; Oy incorporation, NIS2 as a company (operator register, incident process, alerting) and B2B contracts (terms, SLA, DPA — support hours and what happens on failure stated) timed by the first contract — `docs/plans/legal-checklist.md` §1, §4–§6.

Decisions to take when the phase is reached (recommendation in short):

- **MSP model** — decided 2026-11-20: partner level above accounts, see item 7.
- **HA timing** — decided 2026-11-20: two servers are required for B2B availability; the second node is built before the first paying customer, client failover per the item 8 decisions.
- **Open source** — private / open at launch / now; rec: if opened, publish the code but keep operational runbooks and security docs private.
- **Pilot terms** — one-page pilot agreement vs the free-pilot reasoning alone; rec: one page — cheap insurance.
- **Phase 2 order** — rec: partner API/provisioning and the admin-app foundation first, the long tail (MDM guides, report pipeline) after.

## Parked — no slot in the order

- **Legal gates before opening to anyone outside the family** (`docs/plans/legal-checklist.md`): NIS2 duties — ask Kyberturvallisuuskeskus whether a small private free resolver is in scope, operator register, risk model (§1); terms of use before opening or charging (§5); ISP contract check (§3); business setup — toiminimi, payments, account privacy text, Pro "coming soon" page, DPA at the first business customer (§4, §6).
- **Learning rounds** — ongoing study, not tied to the order (work-log 2026-11-09 TODOs).
- **ECS address range expansion** — moot: the Target architecture (2b) removes the ECS mapping (`docs/manual/02-reference.md:250`).

## Done — kept for context

- ts-core migration S-1…S14 (complete 2026-11-17; plan retired 2026-11-18 — git history); layout decision `docs/plans/decisions/2026-11-16-dns-folder-layout.md`.
- `pre-vps-backlog.md` and `b2b-readiness.md` — fully merged here and retired 2026-11-18 (git history).
- Server logging redesign — `docs/plans/decisions/2026-11-17-server-logging.md` (rsyslog writes `auth.log`, log2ram removed), done 2026-11-17; covered old backlog class A #1–#3.
- core/commands split steps 0–5a and all of 5b — decision doc above (2026-11-17 to 2026-11-19).
- deploy mode-only changes missed — fixed in S11 (`--itemize-changes`; old backlog #7).
- Dropped by owner decision: journald ordering root-cause hunt; ovh-dyn "no successful update" warning (moot once DynHost goes); `u_`/`a_` own-domain levels (done 2026-11-05).

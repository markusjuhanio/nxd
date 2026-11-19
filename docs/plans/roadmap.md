# Roadmap — the nxd work order

Status: active (2026-11-18). This file is the single source of truth for what to do and in what order; every item links its decision doc or plan when one exists. **New open items — from decision reports, scans, reviews or deferred tasks — are recorded here, not in scattered notes.** Each item becomes its own Planned task with its own plan file (`.agents/plans/`) when picked up.

Collected from `pre-vps-backlog.md`, `ts-core.md`, `b2b-readiness.md` (all retired 2026-11-18 — git history) and the work-log open items of 2026-11-09. Scan sources: "first report" = `~/scan-reports/workarounds-2026-11-17-first.md`, "second report" = `.agents/reports/workarounds-core-commands-server.md` (git-ignored scratch, removed 2026-11-19 — each item's own text holds what is needed; decision reports gather fresh evidence from the code).

**Model tags** (owner-set 2026-11-19): the default worker for every task — implementation steps and the smaller decisions in item 4 included — is **SWE-2 Flash Max**; reviews always run on **SWE-2 Max** via the `review` subagent profile; **Fusion** = Claude Opus 5.5 High + SWE-2 Flash Max sidekick, run in Devin Desktop. **Fusion** runs the final base check (4b), the pre-move infra scan and the re-scan comparison (item 7) — Fusion only writes its report to `.agents/reports/`, then a SWE-2 Flash Max session reviews it, moves it into place and commits.

**How to run**:
- A decision item: `/decision-report docs/plans/roadmap.md item N`.
- With Fusion, add `draft`: `/decision-report draft docs/plans/roadmap.md item N` (report to `.agents/reports/`, no review, no commit). Then a new session on the default worker: `review .agents/reports/<file>, move it into place and commit`.
- An implementation step: `Plan from roadmap item N`.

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
    - **(b2-2) accounts** — the `accounts` writer; `accounts.lua` goes away.
    - **(b2-3) users/profiles** — the `users`/`profiles` writers; `users.lua` becomes generated.
    - **(b2-4) debug + cleanup** — the `debug_expiries` writer; `debug.lua` becomes generated; the remaining Lua line-surgery is removed.
  - **(b3) readers → DB** — the 18 `core/` readers move to the database. The database lives outside `/opt/nxd/dns` (its `-wal`/`-shm` files must stay out of file-check) — `LIST_PATHS` and the watched paths change together. File-check stops watching the generated `data/*.lua` files; `check` verifies each generated Lua file matches what the database produces. KI modules and the Repo checklist Lua-format coupling change in the same step.
- **(c) docs** — owner docs (data model, recovery — Finnish).

## 3. Pi-hole access and backup-tool decisions

**Model: SWE-2 Flash Max.**

After the data source (item 2) is decided:

- **Pi-hole gravity.db: SQL vs the v6 REST API** (first report D3) — `own-domains.ts` and `clients.ts` shell `sqlite3` with hand-built SQL then `pihole reloadlists`; the repo already has a `fetch` wrapper (`core/pihole/api.ts`), so domain/group management could go through the v6 API. Unverified whether the endpoints cover group assignment and the `p_`/`ua_`/`ud_`/`aa_`/`ad_` model; check `/api/docs` on the server first.
- **Backup tool: custom vs restic/borg** (second report #12) — `backup-infra.ts` + `backup-disk.ts` (~400 lines: tar|age, teleporter export, mount/umount of `/mnt/backup`, prune, status file) vs restic/borg, which give encryption, dedup, pruning and restore-verify in one tool; the fit must cover the deployed age-recipient asymmetric encryption, the teleporter export and the audit-log mirror; the custom format is already verified by `restore-test.ts`.

Watch condition (a check, not a task): **node:sqlite for gravity.db** — when Node declares `node:sqlite` stable (release candidate in the Node 26 docs on 2026-11-13), swap the `pihole-FTL sqlite3` exec calls for prepared statements (ts-core Q10).

## 4. Remaining class A — can run on mini

**Model: SWE-2 Flash Max** — fixes and the four decision candidates alike.

Small fixes:

- **#8 `execCode` copies in `deploy.ts`** — `server/deploy.ts:392-394` and `:785-788` re-type the `code ?? 128+signo` formula instead of importing `execCode` (or a `{code, signal}`-shaped variant). The `core/system/backup-disk.ts` copy was folded in step 5b-1. (first report #3)
- **#9 `awkG6` → `String(n)` for stats.json** — `core/pure/format.ts:126-150` emulates awk `%.6g`, losing precision above 6 digits (`1234567` → `1.23457e+06`); only callers are `core/system/public-stats.ts:55,60`. Changes a machine-read format pinned byte-identical by the core/commands decision (both forms parse identically in JS) — owner yes/no first. (first report #9)

Server-side items:

- **#4 Caddy outbound owner-match rule** — extend the `_dnsdist` pattern (`server/ufw/before.rules:35-36` and IPv6 twin `server/ufw/before6.rules:28-29`, LOG + REJECT) to Caddy's user with an egress allowlist: Caddy needs outbound for ACME DNS-01 via the OVH API (`docs/ki/server/03-security-and-networking.md:69-72`), Let's Encrypt and DNS, so a blanket reject breaks renewals. Caddy's uid is not set in the repo (distro unit default — confirm on mini).
- **#5 Cloud backup target** — encrypted (age) upload of backups to cloud storage; provider is the owner's choice. Needed after the move anyway (a VPS has no USB disk) and protects the current server now. Implementation depends on the backup-tool decision in item 3. (`docs/ki/server/04-operations-and-deploy.md:111`; `docs/manual/05-recovery.md:25`)
- **#6 Release tagging** — tag tested `main` commits (e.g. `v1.4`) so the VPS deploy rule has tags to accept; `deploy <commit|tag>` already exists. No code.

Decision candidates (each needs its own decision report before acting):

- **file-check snapshot pipeline** (first report D1) — `core/checks/files.ts:33-59` builds the watched-dirs snapshot through `find -print0 | xargs -0 sha256sum | awk` plus a second `find -printf` for symlinks; simpler: one in-process `node:fs` walk + `node:crypto` SHA-256 + `readlink`, same output text. A decision, not a direct fix, because file-check is the security-sensitive drift tool: find's traversal semantics (`-xdev`, ordering, error tolerance) must be matched exactly; tests pin the snapshot text.
- **Cron vs systemd timers** (second report #13) — 9 cron jobs (`server/cron/nxd`) + 1 systemd timer (`backup-disk.timer`); timers add journald output capture, `Persistent=` and `systemctl list-timers`, cron is one readable table with per-job log redirects. Either is defensible; running both indefinitely is the workaround.
- **Status/metrics file formats** (second report #14) — five bespoke formats (admin-audit status files, `/var/lib/nxd-updates/status`, `/var/lib/nxd-stats/*.stats` written by dnsdist Lua, `/run/dnsdist/ratelimit.stats`, `/run/nxd-public/stats.json`), each parsed by its own reader; a single status schema or node_exporter-style textfile would unify — the privacy design (counts only) is a real constraint.
- **Deploy engine, probably keep** (second report #15) — `server/deploy.ts` (~800 lines: manifest parser, rsync `--delete --backup`, per-service validation, action column, link sync, rollback across layouts) vs ansible/chef-lite or an `rsync + systemctl` playbook; probably keep — it is the project's declared workflow, and the rollback and file-check contract are repo-specific — but decide knowing the price.

## 4b. Final base check before the API

**Model: Fusion** — report only to `.agents/reports/`; a SWE-2 Flash Max session reviews it, moves it into place and commits.

`scan-workarounds` over the whole repo on the finished base. Besides the usual checks: does every command follow the core/commands shape (`docs/plans/decisions/2026-11-17-core-commands.md`), are names, errors and file layout consistent, and is anything harder to understand than it needs to be. Report only where a simpler or more uniform way exists — no style preferences. Findings that need a choice between options become decision-report candidates.

## 4c. Infra scan before the API

**Model: SWE-2 Flash Max** — `scan-infra` over the repo, after the base check.

## 5. explain-project and test-me round on the finished base

**Model: SWE-2 Flash Max.**

One `explain-project` round and one `test-me` round over the finished base, after item 4c.

## 6. API v1 + Angular frontend

**Model: SWE-2 Flash Max.**

Plan: `docs/plans/api-v1.md` — Node 26 + Fastify + TypeScript API (`api/`), Angular user app (`clients/user/`), SQLite for login data, phases 0–5, security checklist. Built and tested on the home server; stays closed (WireGuard/LAN) until the legal gates below are done. Open questions live in the plan (sign-in method, outgoing email, build host). "Admin app later" per the plan.

Data-source notes (decision `docs/plans/decisions/2026-11-19-data-source.md`, option 3; owner questions answered 2026-11-19): the DNS data lives in its own root-only SQLite store, written only through `api-ctl.ts`; the login database stays separate and owned by the API user — two databases confirmed. File-check stops watching the generated `data/*.lua` files as part of option 3's implementation (roadmap item 2 task b); `check` verifies each generated file matches the database and every data write is logged to `/var/lib/admin-audit/` (who, what, when).

After API v1 (parked, recorded so nothing is lost — work-log 2026-11-09):

- Public page, test-a-domain: answer blocked/allowed per public profile + list name (like `why`), never the IP — strict input validation, rate limits, no logging, caching; Pi-hole v6 API search could be the base (not checked).
- Public page, report-a-domain: spam protection, rate limits, review queue, never auto-block, privacy text for reporter data (mailto flow exists since 2026-11-09).
- Per-profile stats beyond 90 days as monthly totals (idea tied to app.nxd.fi/Pro; privacy text updated at the same time).
- Pro subscription "coming soon" note on the page only once decided; needs a business, payments, privacy text.
- Add `api`/`frontend` (app) DNS domains when implemented (`docs/work-log-archive/2026-10.md:126`).

## 7. Re-scan, then VPS move (class B)

- **Re-scan** — `scan-workarounds` after the API phase and once more right before the move (the backlog's re-scan rule); run it twice to compare: **Fusion (Sonnet 5.5 + Flash Max)** and **Flash Max** alone.
- **Pre-move infra scan** — first update `docs/ki/conventions.md` → Threat model for the VPS and the API, then `scan-infra`; **Model: Fusion**, report only (a SWE-2 Flash Max session reviews it and moves it into place).
- **VPS move** — **Model: SWE-2 Flash Max**; everything that truly needs the VPS:

1. **Public page → root `nxd.fi`, DNS stays `dns.nxd.fi`, absolute profile download links, drop DynHost** — needs the VPS's static IP and the domain/cert/DNS changes at the new host. Procedure `docs/manual/02-reference.md:433`; pre-opening gate `docs/legal-checklist.md:25,54`.
2. **Per-host settings file** — move host-specific values (domain e.g. a test subdomain vs `dns.nxd.fi`, DynHost on/off, IPs) out of hard-coded script values into a per-host file outside the repo; `ovh-dyn.ts` `hostname=dns.nxd.fi` is the known case. Domain-change procedure `docs/manual/02-reference.md:397`.
3. **Test-server setup** — home mini stays as the test server, VPS becomes production (commit → `deploy`+`check` on home → same commit on VPS); own test subdomain + cert, same Debian on both, test server closed/outside NIS2. Uses item 7.2.
4. **Versioning enforcement** — on production `deploy` accepts only a tag; rollback = deploy the previous tag.
5. **Home network on modem DHCP DNS** — owner decision made; configure when the home server becomes the test server (modem has no DoT; short test outages acceptable).
6. **Full restore test during the move** — a live restore onto the VPS doubles as the NIS2 restore test; content-level checks already pass (`restore-test.ts` on the Mac).
7. **Move rehearsal on an hourly-billed VPS** — provision a throwaway VPS, restore from backup, run the move steps, then delete the server; doubles as item 7.6. Owner decision 2026-11-17.
8. **Status page / outage alert** — uptime and outage history monitored from outside the home (a page on the same machine dies with the outage); VPS is the planned host, an external monitor also works; doubles as the NIS2 24 h alert path (`docs/legal-checklist.md:22-25,37,52,54`).

## B2B readiness — parallel owner track

Sell nxd.fi to Finnish IT support companies (MSPs) to resell: per-customer encrypted DNS (DoH/DoT) with ad/tracker/malware/scam blocking, no on-device agent. Prove demand with free pilots first; incorporate and sign contracts only when the first paying customer is close. Merged from `b2b-readiness.md` (retired 2026-11-18); one line per phase. Model: owner/SWE-2 Flash Max.

- **Phase 0 — now, owner actions only (no code)**: talk to 3–5 IT-tukiyritys, offer a free time-boxed pilot; success = concrete "would pay after the pilot" answers; the NIS2 scope question to Kyberturvallisuuskeskus runs in parallel (Parked → legal gates).
- **Phase 1 — after the VPS move**: NIS2 answer → one-page pilot terms → onboard pilot accounts manually via the existing CLI (`add-account`, `add-user`, `set-quota`, `rate-limit`); status/monitoring (item 7 #8) before or at the first pilot.
- **Phase 2 — after API v1** (needs `api/` + `clients/admin/`): MSP hierarchy and roles (the core model change); partner API — scoped account keys on `api-ctl.ts`; audit log UI (per-change history — scope against what admin-log/files.log already capture); debug log UI on `debug-user`/`debug-log` plus a "Salli tämä" → `allow-domain` button; MDM install packages for Windows/Android (iOS `.mobileconfig` exists); report-site pipeline (storage → review queue → blocklist export, never auto-block — formalizes item 6's report-a-domain bullet).
- **Phases 3–4 — after Phase 2**: second VPS for HA (own decision report first; client failover is the hard part); pricing tiers on `set-quota`/`rate-limit` knobs; Oy incorporation, NIS2 as a company (operator register, incident process, alerting) and B2B contracts (terms, SLA, DPA) timed by the first contract — `docs/legal-checklist.md` §1, §4–§6.

Decisions to take when the phase is reached (recommendation in short):

- **MSP model** — sub-accounts under an MSP account vs customer labels inside one account; rec: sub-accounts (matches Account → User → Profile, keeps api-ctl ownership checks simple). Input to item 2.
- **HA timing** — two VPS for the first paying customers vs post-launch; rec: post-launch (single VPS + external monitoring + tested restore + manual failover runbook covers early customers).
- **Open source** — private / open at launch / now; rec: if opened, publish the code but keep operational runbooks and security docs private.
- **Pilot terms** — one-page pilot agreement vs the free-pilot reasoning alone; rec: one page — cheap insurance.
- **Phase 2 order** — rec: partner API/provisioning and the admin-app foundation first, the long tail (MDM guides, report pipeline) after.

## Parked — no slot in the order

- **Legal gates before opening to anyone outside the family** (`docs/legal-checklist.md`): NIS2 duties — ask Kyberturvallisuuskeskus whether a small private free resolver is in scope, operator register, risk model (§1); terms of use before opening or charging (§5); ISP contract check (§3); business setup — toiminimi, payments, account privacy text, Pro "coming soon" page, DPA at the first business customer (§4, §6).
- **Learning rounds** — ongoing study, not tied to the order (work-log 2026-11-09 TODOs).
- **ECS address range expansion** — design option for later, not scheduled; revisit when the address plan needs it (`docs/manual/02-reference.md:250`).

## Done — kept for context

- ts-core migration S-1…S14 (complete 2026-11-17; plan retired 2026-11-18 — git history); layout decision `docs/plans/decisions/2026-11-16-dns-folder-layout.md`.
- `pre-vps-backlog.md` and `b2b-readiness.md` — fully merged here and retired 2026-11-18 (git history).
- Server logging redesign — `docs/plans/decisions/2026-11-17-server-logging.md` (rsyslog writes `auth.log`, log2ram removed), done 2026-11-17; covered old backlog class A #1–#3.
- core/commands split steps 0–5a and all of 5b — decision doc above (2026-11-17 to 2026-11-19).
- deploy mode-only changes missed — fixed in S11 (`--itemize-changes`; old backlog #7).
- Dropped by owner decision: journald ordering root-cause hunt; ovh-dyn "no successful update" warning (moot once DynHost goes); `u_`/`a_` own-domain levels (done 2026-11-05).

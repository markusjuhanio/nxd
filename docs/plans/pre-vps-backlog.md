# Pre-VPS backlog

Collected 2026-11-14 from `docs/work-log.md`, `docs/work-log-archive/`, `docs/plans/`, `docs/ki/` and the owner docs (`docs/manual/`, `docs/legal-checklist.md`): every item deferred to the VPS move or marked revisit/later/deferred. Owner-set order (2026-11-14): ts-core → scan-workarounds on the finished TypeScript base (findings join class A) → class A → API v1 and frontend → VPS move (class B).

## Class A — can be done on mini now (after ts-core, before API v1 and the VPS move)

Proposed order:

1. **Logging redesign with rsyslog** — replaces `save-admin-log` (hourly journald → `auth.log` archiver, `dns/systemd/save-admin-log.{service,timer}`) with rsyslog writing `auth.log` directly; drops the `admin-log.status` writer/reader pair. Prompt text: 2026-11-14 chat history (owner). Recorded: owner prompt; current pipeline `docs/ki/dns/04-operations-and-deploy.md:81`, `docs/manual/01-manual.md:304-305`.
2. **Reboot archiver gap** — covered by item 1: the journal is volatile (current boot only), so entries between the last hourly archiver run and a reboot are lost; rsyslog writes continuously. Recorded: same as item 1; `docs/manual/06-technologies.md:464`, `.agents/plans/2026-11-14-journald-ordering-fix.md:21`.
3. **log2ram removal (optional — owner's own decision)** — drop the package and its `/var/hdd.log` disk mirror. Recorded: `docs/work-log.md` 2026-11-14 entry ("revisit at the VPS move"). Touches: log2ram globs in `trim-caddy-log` (`core/runtime/context.ts:81`, `dns/scripts/system/trim-caddy-log.ts:37-45`, bash `trim-caddy-log.sh:10-11`), `etc/log2ram.conf` in the backup list (`dns/scripts/system/backup-infra.sh:25`), tests `tests/helpers.ts`, `tests/dns/scripts/entry.test.ts`, KI `docs/ki/dns/01-architecture-and-flow.md:23`, `04-operations-and-deploy.md:65,79,86,119`, manuals `02-reference.md:32,473,501,686`, `05-recovery.md:59`, `06-technologies.md:466`.
4. **Caddy outbound owner-match rule** — extend the `_dnsdist` pattern (`dns/ufw/before.rules:35-36` and its IPv6 twin `dns/ufw/before6.rules:28-29`, LOG + REJECT) to Caddy's user, with an egress allowlist: Caddy legitimately needs outbound for ACME DNS-01 via the OVH API (`docs/ki/dns/03-security-and-networking.md:69-72`), Let's Encrypt and DNS, so a blanket reject breaks renewals. Caddy's uid is not set in the repo (distro unit default — confirm on mini). Recorded: owner chat ("left for the VPS move"); not in work-log, KI or manuals. Status checked 2026-11-14: no caddy rule in `before.rules`/`before6.rules`.
5. **Cloud backup target** — encrypted (age) upload of backups to cloud storage; provider is the owner's choice. Needed after the move anyway (a VPS has no USB disk) and protects the current server now. Recorded: `docs/work-log.md` 2026-11-09 "VPS move, backups"; `docs/ki/dns/04-operations-and-deploy.md:111`; `docs/manual/05-recovery.md:25`.
6. **Release tagging** — can start any time, no code: tag tested `main` commits (e.g. `v1.4`) so the VPS deploy rule has tags to accept. `deploy <commit|tag>` already exists. Recorded: `docs/work-log.md` 2026-11-09 "VPS move, versioning".
7. **deploy.sh misses mode-only changes under dir entries** — `dns/scripts/` and `core/` sync via `rsync -rlpc --dry-run` change detection (`dns/deploy.sh:35`), which reported nothing for a 644→755 mode diff (rsync 3.5.0 on mini, verified 2026-11-16); the deploy printed "server is in sync" and skipped, leaving the four new S8 entries non-executable (`sudo: check: command not found`). Fixed by hand with `chmod +x` on mini; self-heals when those files next change content. `install -m` file entries are fine (`deploy.sh:36` compares `%a`). Options: itemized `-i` output parsing, or a post-sync `git ls-files -s` mode pass. Guard added: `tests/dns/scripts/exec-bit.test.ts`. Recorded: S8 deploy 2026-11-16. **Fixed in S11**: `deploy.ts` parses `--itemize-changes` output, so attribute-only (`p` flag) diffs mark the dir row changed; `tests/dns/deploy.test.ts` covers it.

Not scheduled — a condition to check, not a task: **node:sqlite for gravity.db** — when Node declares `node:sqlite` stable (release candidate in the Node 26 docs on 2026-11-13), swap the `pihole-FTL sqlite3` exec calls for prepared statements. Recorded: `docs/plans/ts-core.md:323` (Q10).

Order reason: logging work goes first while the journald change is fresh and before the host move; the rest are independent and slot anywhere.

## Class B — truly needs the VPS

1. **VPS move: public page → root `nxd.fi`, DNS stays on `dns.nxd.fi`, absolute profile download links, drop DynHost** — needs the VPS's static IP and the domain/cert/DNS changes at the new host. Recorded: `docs/work-log.md` 2026-11-09 (carried from `docs/work-log-archive/2026-10.md:127`); procedure `docs/manual/02-reference.md:433`; pre-opening gate `docs/legal-checklist.md:25,54`.
2. **Per-host settings file** — move host-specific values (domain e.g. a test subdomain vs `dns.nxd.fi`, DynHost on/off, IPs) out of hard-coded script values into a per-host file outside the repo; `ovh-dyn.ts` `hostname=dns.nxd.fi` is the known case (`docs/plans/ts-core.md:117`). Deferred from class A by owner decision 2026-11-14: all host, domain, IP and DynHost work waits for the VPS move. Recorded: `docs/work-log.md` 2026-11-09 "VPS move, test setup"; domain-change procedure `docs/manual/02-reference.md:397`.
3. **Test-server setup** — home mini stays as the test server, VPS becomes production (commit → `deploy`+`check` on home → same commit on VPS); own test subdomain + cert, same Debian on both, test server closed/outside NIS2. Needs the VPS to exist; uses the per-host settings file (class B #2). Recorded: `docs/work-log.md` 2026-11-09.
4. **Versioning enforcement** — on production `deploy` accepts only a tag; rollback = deploy the previous tag. Needs the production host. Recorded: `docs/work-log.md` 2026-11-09.
5. **Home network on modem DHCP DNS** — owner decision made; configure the modem's DHCP DNS when the home server becomes the test server (modem has no DoT; short test outages acceptable). Needs the VPS: the home server becomes the test server only once the VPS is production. Recorded: `docs/work-log.md` 2026-11-09.
6. **Full restore test during the move** — a live restore onto the VPS doubles as the NIS2 restore test; content-level checks already pass (`restore-test.sh` on the Mac). Doing it earlier needs a scratch Debian target. Recorded: `docs/work-log.md` 2026-11-09; `docs/work-log-archive/2026-11.md:477,495`; `docs/ki/dns/04-operations-and-deploy.md:111`; `docs/manual/05-recovery.md:25`.
7. **Status page / outage alert** — uptime and outage history monitored from outside the home (a page on the same machine dies with the outage); VPS is the planned host, an external monitor also works; doubles as the NIS2 24 h alert path. Recorded: `docs/work-log.md` 2026-11-09; `docs/legal-checklist.md:22-25,37,52,54`.

## Class C — no longer relevant

1. **journald ordering root cause** — investigation dropped per owner decision; the volatile-journal fix is verified including a reboot test; remaining leads are upstream systemd behaviour and log2ram (its own decision → class A #3). Recorded: `docs/work-log.md` 2026-11-14; `.agents/plans/2026-11-14-journald-ordering-fix.md`.
2. **ovh-dyn "no successful update" check warning** — dropped 2026-11-05 because DynHost is temporary until the VPS move; the move removes DynHost entirely, so the warning stays moot. Recorded: `docs/work-log-archive/2026-11.md:878`.
3. **`u_`/`a_` own-domain levels "later"** — done: Phase 4b verified on the server 2026-11-05. Recorded: `docs/work-log-archive/2026-10.md:86`.

## Checked, out of scope — deferred for non-VPS reasons

- NIS2 duties (ask Kyberturvallisuuskeskus whether a small private free resolver is in scope; operator register; risk model): before opening, owner/legal — `docs/legal-checklist.md` §1, work-log 2026-11-09.
- Terms of use: before opening to others or charging — work-log 2026-11-09, `docs/legal-checklist.md` §5.
- ISP contract check (public/paid service allowed on the home connection): `docs/legal-checklist.md` §3.
- Business setup (toiminimi, payments, account privacy text, Pro "coming soon" page note once decided; DPA at the first business customer): work-log 2026-11-09, `docs/legal-checklist.md` §4,§6; DPA also `docs/work-log-archive/2026-10.md:118`.
- ECS address range expansion (`docs/manual/02-reference.md:250`, "aluetta voi laajentaa myöhemmin"): design option for later, not scheduled — revisit when the address plan needs it.
- API v1 (`docs/plans/api-v1.md`): own roadmap, scheduled after class A and before the VPS move (owner order 2026-11-14); its plan says built and tested on the home server before the move. Open questions (sign-in, email provider, build host) and "Admin app later" wait for it.
- API-phase public-page features (test-a-domain, report-a-domain): after API v1 — work-log 2026-11-09.
- Per-profile stats beyond 90 days (monthly totals): idea tied to app.nxd.fi/Pro — work-log 2026-11-09.
- Add `api`/`frontend` DNS domains when implemented — work-log 2026-11-09, `docs/work-log-archive/2026-10.md:126`.
- Lua data files → JSON for the API: ts-core Limit, revisit when API work starts — `docs/plans/ts-core.md:307`.
- Learning rounds: ongoing study, not VPS-timed — work-log 2026-11-09.
- ts-core S4a–S12: the current project ahead of this backlog — `docs/plans/ts-core.md`.

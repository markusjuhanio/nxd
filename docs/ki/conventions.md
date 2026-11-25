---
id: KI-CONVENTIONS
domain: global
category: conventions
---

# Global conventions

Project facts the rules and skills rely on. Skills read these sections by name: keep the headings; write `none` where a section does not apply.

This file and the rest of `docs/` (`ki/`, `plans/`, `work-log*.md`) are tracked in this repo — agent docs are committed and pushed with the code. Scratch files (task plans, reports, the review marker) live in `.agents/` and are git-ignored.

## Project

- Name: nxd
- What it is (one line): private encrypted DNS service (DoH/DoT) with per-profile filtering, on a Debian home server (`mini`); API and web apps planned.
- Domains (code folder → KI folder):
  - `server/` + `commands/` → `docs/ki/server/` (Active): TypeScript, Lua (dnsdist), config files, one HTML template
  - `core/` → `docs/ki/core/` (Active): shared TypeScript core for `commands/`, `api/`, `clients/` — also holds the command logic the `commands/` entry files call (`core/<topic>/` modules); Node 26 type stripping, `node:` built-ins only
  - `api/` → `docs/ki/api/` (Planned: Node.js, Fastify, TypeScript, SQLite; plan in `docs/plans/api-v1.md`)
  - `clients/admin/` → `docs/ki/clients/admin/`, `clients/user/` → `docs/ki/clients/user/` (Planned: web frontend)

## Rules

- Input: validate all external input (CLI args, API params, files) against a strict allowlist pattern before use; ✗pass unvalidated input to shell, sed/grep, SQL or file paths.
- Docs: every task updates the KI modules and owner docs its plan lists under docs to update (Direct mode: those the change touches), in the same task. The full update-docs and sync-kis passes run once when a work-order item (or a split series of tasks such as b2-1…b2-4) is finished, not after every task.
- `api/` and `clients/`: rules come from their KI modules once those exist; until then from `docs/plans/api-v1.md`. Do not invent conventions the KIs or the plan do not state.
- TypeScript (`core/`, later `server/` and `api/`): erasable syntax only; only `node:` built-ins at run time, no runtime deps/`node_modules` on the server; external programs only via `core/runtime/exec.ts` (argv array, `shell: false`; ✗`exec`/`execSync`/`shell: true`/string commands/shell argv[0] unless `allowShell`); secrets never in a child's argv or env (stdin or fetch body); config values never written into `process.env` (passed per call via `env`/`input`); failure = non-zero exit + lowercase stderr.
- TypeScript style, enforced on the Mac by Prettier + ESLint (`eslint.config.js`; devDependencies only, never shipped): semicolons on, single quotes, braces on every `if`/`else`/`for`/`while` block even one-liners, object keys + interface/type fields + imports/exports sorted alphabetically, class members grouped public → protected → private (constructor first) sorted alphabetically inside each group. Functions are `const` arrow functions (`export const name = (…) => { … };`), enforced by `func-style`. Local variables keep dependency order — no tool enforces it; reviewers check.
- Lint/format tooling choice: Biome was compared first — it covers braces (`useBlockStatements`), semicolons/quotes (formatter), object keys, interface members and import sorting, but has no stable class-member-ordering rule and its interface-member sort skips `type X = {...}` literals → chose Prettier + ESLint (`typescript-eslint` strictTypeChecked + `eslint-plugin-perfectionist` + `eslint-config-prettier`).
- External software terms: use the installed versions' names (Pi-hole v6: allow/deny list, not whitelist/blacklist).
- Work order: `docs/plans/roadmap.md` is the single ordered list of upcoming work; open items from decision reports, scans, reviews and deferred tasks are recorded there, not scattered in reports or notes. Each item carries a Model tag (Fusion for the Target architecture decision report — roadmap 2b — and the big scans: roadmap 4d and item 7's scans — SWE-2 Flash Max for the rest; reviews run on SWE-2 Max via the `review` subagent profile).

## Secrets

- Never in git: `server/data/`, `*.env`, keys, tokens, `pihole.toml`, generated pages, WireGuard configs; provide `*.example` instead.
- Never in output, logs, work-log, docs or commits: DoH paths, DoT names, download paths, tokens, passwords, keys, emails, personal data, customer domain names. Describe them ("rotated the DoH path of profile X") or use invented examples (e.g. `a3f9c1_liisa`).

- Passphrases and private keys: a passphrase is typed only at the tool's own prompt (gpg); a private key is given as a file path at run time (age `--key` or `AGE_KEY_FILE`). ✗passphrase files, passphrases in arguments or environment variables, ✗searching the disk for key files.

## Git

- Branch and push policy: commit straight to `main`, no PRs.
- Commit style: short lowercase imperative subject (`add ...`, `fix ...`, `update ...`), one line, no body, no trailers.
- Who commits and pushes: the agent proposes the commit message; commit and push only after the owner approves it.

## Deploy

- How changes reach production: `deploy` on the server (`mini`) syncs files listed in `server/manifest` from the repo clone at `/opt/nxd/repo`; then `file-check accept` → `check`.
- Who runs it: owner. The repo is the single source of truth; nothing is edited directly on the server.
- Paths that need a deploy: files listed in `server/manifest` or `server/links` — `server/` paths plus repo-root `commands/` (S14), `core/` and `package.json` (S1b). Docs-only and other changes outside those: "Not needed".
- How to confirm what is deployed: `deploy status` output from the owner, showing `repo: X · deployed: X` with the same hash.

## Local checks

- Commands the agent may run in the workspace: `node --check <file.ts>`, config syntax checks against the repo file (e.g. `unbound-checkconf <file>`), stub tests in a temp directory with stubbed commands.
- TypeScript checks (repo root, via fnm): `fnm exec --using=.node-version -- npm ci`, `fnm exec --using=.node-version -- npx tsc --noEmit`, `fnm exec --using=.node-version -- node --test tests/`, `fnm exec --using=.node-version -- node --check <file.ts>`. (`node --test` bare also discovers `commands/system/restore-test.ts` via its `*-test.ts` glob — keep the `tests/` argument.)
- Format/lint (Mac only, repo root, via fnm): `fnm exec --using=.node-version -- npx prettier --check .` / `npx prettier --write .`, `fnm exec --using=.node-version -- npx eslint .` (`npx eslint --fix .` for autofixable). `.prettierignore` excludes `node_modules/`, `dist/`, `package-lock.json`, `docs/`, `server/data/`, `server/**/*.html` and `.devin/` — prettier must never see those.
- npm script equivalents in `package.json` (`npm test`, `npm run typecheck|lint|lint:fix|format|format:check`, `npm run check` = all four, `npm run audit` = `npm audit --production`) — same commands, still run via `fnm exec --using=.node-version --`.
- Never run: `server/deploy.ts`, user/profile scripts, anything with `sudo`, `systemctl`, `ufw` or `pihole`. The local machine's own config (`sshd -t` without `-f`) says nothing about the server.

## Owner docs

- Location: `docs/manual/` and `docs/plans/legal-checklist.md`.
- Work order: `docs/plans/roadmap.md`.
- Language: Finnish. Commands, paths, config keys and proper names stay as written (DoH, DoT, Pi-hole).
- Files and what each holds:

| File | Content |
|---|---|
| `docs/manual/01-manual.md` | short quick reference ("pikaopas"): architecture, components, command tables, workflows |
| `docs/manual/02-reference.md` | details: component settings, data model, filtering, limits, domain and certificates, security, data/logs/schedules, public page, repo and deploy, full command list, file list |
| `docs/manual/03-troubleshooting.md` | check warnings, `why`, debug mode, when a part fails |
| `docs/manual/04-incident.md` | suspected break-in steps |
| `docs/manual/05-recovery.md` | backups, restore, moving to a new machine |
| `docs/manual/06-technologies.md` | background technologies with examples |
| `docs/plans/legal-checklist.md` | legal checklist: NIS2 duties before opening, licences, connection contract, company, consumer protection, privacy for paying customers |

- Style: read on both phone and Mac; concise but clear, with worked examples; multi-line commands in fenced code blocks so they can be copied whole on a phone.
- Extra rules (on top of `update-docs`):
  - Details go to `02-reference.md`; `01-manual.md` stays short and changes only when a command, workflow or component summary changes.
  - Every `docs/manual/` file starts with the file list line; keep it in sync if a file is added.
  - Where changes land: new command → `02-reference.md` `## Komennot` and the `01-manual.md` command tables; new file → `02-reference.md` `## Tiedostot`; changed limit → `02-reference.md` `## Rajat` and `01-manual.md` section 2.2; new check warning → `03-troubleshooting.md`.
  - Finnish grammar check example: "jos jokin … epäonnistuu", not "mikään".
  - External software order from source only, e.g. Pi-hole's CNAME check runs on the upstream answer, not before unbound.
- No style rewrites by `test-me` (only `test-me`'s wording and example improvements skip these; every factual update from code or KI changes goes in as usual): `04-incident.md`, `05-recovery.md`, `docs/plans/legal-checklist.md`.

## Threat model

- A private, closed DNS service (owner's family only, see `docs/plans/legal-checklist.md`), reachable from the internet over DoH/DoT; secret paths/names act as the credentials.
- dnsdist listens on loopback, the LAN and VPN addresses (`:53`), the loopback DoH h2c port (`:8053` — Caddy's pooled upstream since the public `:8443` TLS listener was retired) and the DoT backend behind Caddy (`:8853`); unbound on loopback only (`docs/ki/server/01-architecture-and-flow.md`). DoH arrives one way: the portless URL `https://<sni>/dns-query` → Caddy `:443` `/dns-query` → h2c to `127.0.0.1:8053` (the proxied leg arrives from `127.0.0.1` with the client SNI copied into the `x-nxd-sni` header and the client IP into `X-Forwarded-For`, which `addDOHLocal` trusts). No dnsdist port is reachable from the internet — the `:53`/`:8053`/`:8853` binds are not — so "open recursion" checks apply to dnsdist's front only. Pi-hole was uninstalled at stage C2-3.
- DNS query logging is off on purpose (privacy: no per-query logs, no query database — the daily stats counts are the only query data). Logging turned on is a finding; missing query logs are not.
- Shell scripts choose `set -e`, `set -u` or explicit `|| exit` on purpose; missing `set -e` alone is not a finding. TypeScript commands return the exit code from `main`; a thrown error goes through `runMain` (`core/runtime/cli.ts`) — a `NxdError` or other value prints its message to stderr and exits 1, an `ExecError` exits the child's own code; an unhandled rejection or a missing `return`/exit path is the TS equivalent of a missing `set -e`. A command's own non-zero exit is always a thrown `NxdError` — the only non-thrown non-zero exit is a declined or EOF confirm prompt (silent or after `cancelled`, exit 1); child-code passthroughs (`ExecError`, `debug-log`'s tail) and signal exits (128+n) are not command exits.

## Repo checklist

Mistakes that have happened in this repo. `verify-changes` checks each line. Add a line when a new kind of mistake is found.

- New or moved file that must reach the server → a line in `server/manifest` (`repo|server|owner:group|mode|after`), and the manifest ends with a newline.
- New command → `server/links` and the `commands` list (`core/system/command-list.ts`); behavior change → `commands` text updated.
- Command messages lowercase with correct punctuation, prompts `(y/n)` (`docs/ki/server/06-conventions.md`).
- `api/`: an account reaches only its own users and profiles; arguments passed to root scripts are validated (command injection).
- `api/` or `clients/` change: lock file updated in the same change; no `node_modules/` or `dist/` in the diff.
- Backup contents (`backups.ts` `LIST_PATHS`/`state/`) or restore steps (`docs/ki/server/04-operations-and-deploy.md` §4, `docs/manual/05-recovery.md`) change → update `restore.ts` expectations together; the `infra-backup-*.tgz.age` name pattern lives in `backups.ts` (write + prune + count in one file — was split across `backup-infra.ts`/`backup-disk.ts`; `restore-test` still accepts old `.gpg` archives).
- Status files in `/var/lib/admin-audit/` shared between a writer and `check`/`details` readers (`backup.status`) → writer and readers change together.
- The `jobs/<name>` status files in `/var/lib/admin-audit/jobs/` (`OK=`/`ERR=`/`MSG=` KEY= lines, the `backup.status` convention) are written by `runJob` and read by `jobsStatus`, both in `core/system/jobs.ts` → writer and reader change together; the four wrapped command mains (`safesearch-update`, `lists-update`, `public-stats`, `trim-stats`) and the `EXPECTED` name/staleSec table change with the `server/cron/nxd` schedules.
- Node major pin → `package.json` engines, `.node-version`, `core/runtime/node.ts`, `server/apt/nodejs.list` (`node_26.x`) change together.
- The `safesearch` store table (`target` TEXT PRIMARY KEY, `ips` comma-joined sorted addresses — roadmap 4d D2; it replaced `safesearch.lua`, the last generated `.lua` data file, whose render/parse pair left with it) is the SafeSearch data home: `safesearch-update` writes it via `writeStore` (`replaceSafesearchRows`) and `configCdbEntries` (`safe/<target>` keys) + `getWhy`'s kids check read it (`listSafesearchRows`) — the row shape is the same string the cdb value carries, so writer and readers change together. `accounts.lua` is retired (roadmap 2 b2-2): no live reader or writer touches it, and no fixture text survives (4d-P5 — tests seed `AccountRow` literals).
- `writeStore` (`core/store/publish.ts`) has no publish scope since C2-2: every store write commits the mutation in one transaction, appends one `data.log` audit line and republishes `users.cdb` + `config.cdb` in a single bundle version — a write that does not touch the record inputs comes back `unchanged`.
- Store schema table set (`STORE_SCHEMA` in `core/store/db.ts`) ↔ the literal table list `core/system/restore.ts` checks in `sqlite_master` + the `STORE_SCHEMA` exec in `tests/helpers.ts` `makeBackupFixture` → change together.
- `own_domains` rows ↔ `users.cdb` own-rule embedding (roadmap 2b A2, store-only since C2-1) — the writers (`resolveOwnTarget`/`requireOwnDomain`/`addOwnDomain`/`deleteOwnDomain`/`ownStoreDrop`/`listOwnDomains` in `core/users/own-domains.ts`), the four domain commands and the `ruleApplies` reach rules in `core/users/users-cdb.ts` (account/user deny → all profiles, allow → `default`/`ads`; profile → itself) are one logical rule set → change together.
- `lists` table status columns (`last_ok`/`name_count`/`last_error`) are written by `lists-update` (`core/lists/fetch.ts` → `setListStatus`) and read by `check`/`details` (`core/checks/lists.ts` `listsStatus` → the `Lists` row `fetch` suffix + `lists` warn) → writer and reader change together. The row's `domains` figure is not a column — it is the live `current/blocklist.cdb`'s record count via `cdbRecordCount`, not the `name_count` sum.
- `cdbRecordCount` (`core/cdb/read.ts`) counts a cdb's records as `Σ(len >> 1)` off the 256 header table lengths — it copies the writer's `len = max(1, records*2)` slot rule (`core/cdb/write.ts` `SLOTS_PER_RECORD`/`MIN_TABLE_SLOTS`) → a table-size change lands in both.
- Downloaded blocklist file name `listFileName(url)` (`core/lists/sources.ts` — `sha256(url)[:16].txt`) is written by `lists-update` to `/var/lib/nxd/lists/` and read back by A4's CDB generator → the url→file rule changes in one place.
- The `/var/lib/nxd` data-dir mode (`openStore` `0o711` traverse-only so `_dnsdist` reaches `bundle/` below it) is stated by `tests/core/store/db.test.ts`, `docs/ki/core/01-shared-core.md`, `docs/ki/server/04-operations-and-deploy.md` §4, `docs/manual/03-troubleshooting.md` and `docs/manual/05-recovery.md` → a mode change lands in all of them.
- `wireName` (`core/cdb/names.ts`) is the single DNS-wire key format shared by the CDB generator, `cdb-fixture.ts` and the stage-C1 dnsdist lookups — `dnsdist.conf`'s per-thread FFI decodes the wire qname for its own-rule matchers, and the response-path CNAME uncloak builds `newDNSName` lookup keys the same way (A1 `test-cdb.conf` proved the layout) → a key-format change lands in all of them.
- The cdb value layouts (`core/cdb/records.ts`) are the single definition the generator, `read.ts`, the A5 `why`/`inspect` commands and the stage-C dnsdist parser share → a layout change lands in all of them. `users.cdb` record v1 byte 3 is reserved-zero since C2-2 (was the ECS profile number — dnsdist never read it): a field reuse or a header change needs a record-version bump, not a silent fill.
- `core/cdb/decide.ts` is the single definition of the bundle's domain decision (own-rule matching, the two-lookup blocklist mask, allow-beats-deny order, the threat bit, the kids SafeSearch trigger) → shared by `why` and the stage-C1 Lua decision port in `server/dnsdist/dnsdist.conf` (request-time FFI step + response-path `domainBlocked` for CNAME uncloak) → change together.
- `parseListLine` (`core/lists/blocklist.ts`) is the single list-line→name parse rule inside the CDB generator (`blocklistEntries`). `countListNames` (`core/lists/fetch.ts`) stays a deliberate looser copy (name-shaped count only, no kind/exact-vs-below split) — but a `||` line counts only with its `^` terminator, the same line `parseListLine` drops (a terminator-less `||name` line produces zero rules, so it must not feed the health guards).
- `0.0.0.0`/`::` answer = blocked is the shared convention — produced by `dnsdist.conf` (the `Spoof` block answers and the `forgeBlock` CNAME-uncloak rewrite, the Pi-hole-NULL shape) and read by `core/checks/domain.ts` (`live === '0.0.0.0'`) → change together.
- `profileCategories` (`core/lists/sources.ts`) copies the KI-02 §4 feed-matrix knowledge (group ↔ lists → profile ↔ categories) → a matrix change lands in both.
- The bundle publisher layout (`core/cdb/bundle.ts`: `v<n>` dir, MANIFEST `version`+sha256 lines, member names limited to `[\w.-]+`, `current` rename, keep-3) is written by `writeStore`/`lists-update`/`bundle-build` — every publish serializes on `<bundleDir>/.publish.lock` (the whole publish incl. the `.build-*` staging sweep; ~180 s wait then `bundle publish is busy, try again`) — and read through `currentCdb` by the `why`/`inspect` commands, the stage-C1 `maintenance()` bundle watch (`dnsdist.conf` reads `current/MANIFEST` once a second, `reload()`s the stores on a version change, reports the loaded version to `/run/dnsdist/bundle.version` for `check` — written only when all three reloads succeed, so a failed reload keeps the old marker and `check` warns `bundle` DRIFT — and `loadedVersion` moves only on the same condition, so a failed reload is retried on the next 1 s tick) and the stage-D puller → a layout change lands in all of them. The member set is `blocklist.cdb` + `users.cdb` + `config.cdb` — a member change lands in the `publishBundle` callers' file/probe lists, `MANIFEST` and the `maintenance()` reload list together.
- Two pid-file locks share the helper in `core/runtime/fsx.ts` (`acquireFileLock`/`withFileLock`: exclusive create carrying the holder's pid, a dead pid is reclaimed after re-checking the file still holds the seen content — a sub-millisecond read→unlink window remains (two holders possible in the worst case), release unlinks only on own pid): `<bundleDir>/.publish.lock` serializes bundle publishes, `<deployStateDir>/deploy.lock` serializes `deploy` runs → a new bundle writer or a new deploy entry path must take the matching lock.
- `users.cdb` reads `profiles`/`limits`/`debug_expiries`/`own_domains` — a schema or semantic change to those tables feeds the record → change `core/users/users-cdb.ts` with them.
- `config.cdb` keys `ip`/`safe/<target>`/`dbg/<user>`/`statkeys` are written by `configCdbEntries` (`core/store/publish.ts` — `ip` from `limits._ip`, `safe/` from the `safesearch` table (`listSafesearchRows`), `dbg/` from `debug_expiries`, `statkeys` from the stats-on profile keys) and read by `dnsdist.conf` (`ip` once at config load for `MaxQPSIPRule`, `safe/` via the `nxds` tag lookup, `dbg/`+`statkeys` in the maintenance sweeps) → a key name or value-format change lands in both.
- The `u/<user>/<profile>` alias key is produced by `usersCdbEntries` (`core/users/users-cdb.ts`), bound to plain-DNS source ranges as string literals in `dnsdist.conf`'s `BINDS` table, and grep-guarded by `checkProfileBind` (`core/profiles/lifecycle.ts`, called by `del-profile`/`del-user`) → the three change together.
- Plain `:53` frontends (`setLocal`/`addLocal` in `dnsdist.conf`) carry `enableProxyProtocol=false` — dnsdist 2.x defaults it on and `127.0.0.1` is a PROXY source for the DoH/DoT `setProxyProtocolACL`, so without it direct loopback queries die as malformed PROXY lines → a new plain frontend or a proxy-ACL change lands here together.
- `trustForwardedForHeader` on the DoH listener (`addDOHLocal` in `server/dnsdist/dnsdist.conf`) trusts `X-Forwarded-For` only because Caddy's `reverse_proxy` (`server/caddy/Caddyfile` `/dns-query` route) discards client-sent `X-Forwarded-*` values and sets the real client — a `trusted_proxies`, `header_up` or route change that alters that must drop the option.
- `/var/lib/nxd-deploy/pending` — deploy's pending post-actions file (4d D4; written/read by `server/deploy.ts`) — its lines are the manifest post-action vocabulary (`server/manifest` header comment line 1, `docs/ki/server/04-operations-and-deploy.md` §1, `docs/manual/02-reference.md`) → change together.
- The Caddy linter env (`/opt/nxd/dns/config.env` + `/etc/caddy/ovh.env` merged in that order — later file wins, a missing file contributes nothing) is defined once in `core/runtime/config.ts` `caddyEnv`, used by `server/deploy.ts`'s `caddy adapt` gate and `core/system/caddy.ts`'s `caddy validate` ↔ the `EnvironmentFile` lines in `server/systemd/caddy.service.d/*.conf` load the same set → a file-set change lands in all of them.
- The DoH endpoint `https://<sni>/dns-query` (portless → `:443`) is defined once in `core/pure/doh.ts` (`DOH_PATH`/`dohUrl`) — server-side copies `server/dnsdist/dnsdist.conf` (`P.doh`, the `addDOHLocal` urls), `server/caddy/Caddyfile` (the `*.{$DOMAIN}` `/dns-query` route — path literal, GET/POST guard, 64 KB `request_body` cap, pooled h2c `reverse_proxy` to `127.0.0.1:8053` — the canonical client path since the URL went portless), `server/ufw/before{,6}.rules` dports, `core/checks/probes.ts` `EXPECTED` + `ports.ts`/`events.ts` port filters, the `core/pure/doh.ts` import in `core/checks/probes.ts`/`core/profiles/lifecycle.ts` and the owner docs/router port forward → change together (roadmap 4f; the Caddyfile route added by the 2026-11-22 production fix).
- The DNS credential is the profile SNI for BOTH DoH and DoT since roadmap 4f (the `/dns-<hex>` path credential is gone; the `profiles.path` column was dropped at P7): `server/dnsdist/dnsdist.conf`'s FFI proto-4|5 branch (DoT: TLS SNI; DoH: the `x-nxd-sni` header) ↔ `core/users/users-cdb.ts` sni key ↔ `core/cdb/decide.ts` `userRecordFor` ↔ `core/profiles/lifecycle.ts` sni generation ↔ `core/profiles/mobileconfig.ts` ServerURL ↔ `server/caddy/Caddyfile`'s `header_up X-NXD-SNI {http.request.tls.server_name}` (copies the client SNI into the per-request header on the `:443` DoH path — required because the upstream h2c conn is pooled: a per-connection credential would pin the first client's) ↔ `rotate-dot-name`'s re-render → one logical credential, change together.
- `/var/lib/nxd-threats/<date>.log` is written by `dnsdist.conf`'s `threatLog`, its dir created by `server/system/tmpfiles-dnsdist-stats.conf`, and documented in the KI-04 retention table → the three change together.
- The `LIST_SOURCES` url set (`core/lists/sources.ts`) ↔ the `lists` table catalog (`lists-update`'s `syncListRows` sync since C2-1) and the `file:///opt/nxd/dns/lists/` paths (`core/lists/custom/` → manifest target `server/manifest`) → a new/renamed blocklist goes through the catalog + `lists-update`, and file:// paths match the deploy target.
- `nxd-whitelist.txt` (`ctx.listsSrcDir`, `core/lists/custom/` → `/opt/nxd/dns/lists/`) is parsed by `whitelistRules` (`core/lists/whitelist.ts`) and merged into every `users.cdb` record's allow rules by `usersCdbEntries` → the file name/format and the merge change together; a whitelist edit takes effect on the next `bundle-build` or any store write (`lists-update`'s `writeStore` republishes `users.cdb`).
- `sqlite3` CLI output cannot carry control characters — list mode prints them in caret notation (`char(31)` arrives as `^_` text, A2) — a multi-field text protocol belongs behind `hex()`-armoring + decode (the A2 import's `LIST_SQL`/`LINK_SQL`/`unhex`, deleted with `core/pihole/` in C2-1) or JSON1 functions, never a raw control-char separator.
- The `commands` list text lives in `core/system/command-list.ts` and its golden literal in `tests/core/system/command-list.test.ts` → update both.
- file-check watched paths (`fileCheckPaths` default in `core/runtime/context.ts`, ported from `FC_PATHS` in `file-check.sh`) covering deploy-managed trees (`/opt/nxd/commands`, `/opt/nxd/dns`, `/opt/nxd/core`, `/opt/nxd/package.json`) → change together with `server/manifest` targets.
- A script's deployed path or name changes → every reference in the same commit: `server/cron/nxd`, `server/systemd/*.service` `ExecStart`/`ExecStartPost`, `server/links` targets, comments naming the script.
- Deploy-engine changes → `server/deploy.ts` + `server/manifest` + `server/links` + `tests/server/deploy.test.ts` together.
- `file-check` output (`Files · …` first line, `  added|changed|removed` rows) is produced by `core/checks/files.ts` `checkFiles` and consumed only by the `file-check` command — the `check`/`check-details` commands read `kind`/`crash`/`changes` and render the status through `filesStatusText` (4d-P3) → format changes land in `core/checks/files.ts` and the consumers together.
- `/var/lib/nxd-updates/status` (`TS=`/`UPD=`/`ERR=`) is written by `checkUpdates` and read by `updatesStatus`, both in `core/system/updates.ts` → writer and reader change together.
- Caddy access-log JSON fields (`ts`, `status`, `duration` and nested `request.method`/`request.remote_ip`/`request.uri` — `server/caddy/Caddyfile` `format json`) are parsed by `core/system/caddy.ts` `caddyEntry` for `check`/`details`/`live` → a Caddyfile log-field change lands there together (since roadmap 4f every access-log line is web traffic — no DoH split — because the `*.{$DOMAIN}` site carrying the `:443` `/dns-query` route has no `log` block; the parsed `caddyEntry` fields feed `check`/`details`/`live`).
- `/var/lib/admin-audit/files.log` line format (`<isoLocal stamp> <change line>`) is written by `core/checks/files.ts` and parsed at fixed offsets by `events.ts`'s FILE source → writer and reader change together.
- Rotated `/var/lib/admin-audit/` logs (`auth.log`, `files.log`, `data.log` — the writers are rsyslog, `core/checks/files.ts`, `core/store/audit.ts`) ↔ the file list in `server/system/logrotate-admin-audit` → a new audit log is added to the stanza in the same change.
- A name/domain/qps/minutes rule or a fmt/kfmt/pl/ago helper changes → it belongs in `core/pure/`, shared by every command — not copied into a command file.
- Command ↔ the core functions it calls — command tests pin the exact output (`tests/commands/<group>/`); no plain `export const main = <core fn>` aliases remain — the last, `system/update-check`, became a real main in 4d-P1.
- `~/agent-setup/scripts/*.sh` paths are copied into skills, `~/agent-setup/workflow.md` and `~/.config/devin/config.json` (Exec allows + Stop hook) → script path or name changes go to all of them.
- TypeScript style/format rules change → `eslint.config.js` + `.prettierrc.json` + the conventions.md → Rules style bullets change together.
- Plan-file section names → `~/agent-setup/workflow.md` (Planned), `~/agent-setup/scripts/check-plan.sh` (`SECTIONS`), `~/agent-setup/agent-template/SETUP.md` (test 5) change together.
- Agent-file layout (mode test `docs/ki/conventions.md` in the repo, `$PROJ`/`$SCRATCH` paths) is copied into `~/agent-setup/workflow.md` ROOTS, `~/agent-setup/global-rules.md` FLOW, every skill preamble, `~/agent-setup/scripts/review-gate.sh`, `~/agent-setup/scripts/archive-work-log.sh` and `~/agent-setup/agent-template/SETUP.md` → change together.
- `collect-evidence.mts` is standalone — only `node:` imports, never `core/` or `server/` (the `/tmp` run copy cannot use the untrusted server repo) → keep it that way.
- The evidence runbook (scp → `sudo node /tmp/collect-evidence.mts` → rsync → `shasum -c` → `rm`) is copied in the `.mts` header comment, KI-05 §Suspected Break-In, `01-manual.md` §collect-evidence and `04-incident.md` step 3 → change together.
- `pipe()`'s SIGPIPE teardown (`core/runtime/exec.ts` — a later stage's close/error or its stdin error destroys the previous stage's stdout, so the writer dies like under bash) ↔ `collect-evidence.mts` `pipeTar`'s hand-rolled version (downstream child 'close'/'error' → `pack.stdout.destroy()` — no stdin-error trigger; standalone, so it cannot import `exec.ts`) → change together.
- Top-level code dirs (`core/`, `commands/`, `server/`) ↔ `tsconfig.json` include, `.gitignore`/`.prettierignore` data+html rules, `tests/` mirror → add/rename one, change the rest.
- The deploy re-exec pair `server/deploy.ts` → `dns/deploy.ts` ↔ `server/links` `deploy` target + the `server/manifest` `deploy.ts` row → change together (the `deploy` link target `/opt/nxd/dns/deploy.ts` itself is unchanged across layouts; pre-S11 `dns/deploy.sh` checkouts are no longer deployable — 4d-P5).
- `package.json` `scripts` mirror the Local checks commands (incl. the `tests/` argument of `node --test tests/`) → change together.
- The `[DNSDIST-OUT]`/`[CADDY-OUT]` kernel log prefixes are written by `server/ufw/before.rules` + `before6.rules` (owner-match egress blocks) and read by `core/checks/check.ts` (warn names), `core/system/events.ts` (`OUT` lines), `tests/` fixtures and the manuals → they change together.
- `/run/dnsdist/upstream` (`name=up|down` lines) is written by `dnsdist.conf` `maintenance()` `getServers()` dump and read by `core/checks/check.ts` → `check-all.ts` `Resolver` row + `fallback`/`fallback-down` warns → change together.
- `/run/dnsdist/doh` (`last=` Unix timestamp of the latest DoH query + `<minute-epoch>=<count>` buckets, pruned to the last 1440 minutes) is written by `dnsdist.conf` `maintenance()` and parsed by `core/dnsdist/stats.ts` `dohDump`/`dohDelta` — the readers are `core/checks/check.ts` (the `DoH` row) and `core/system/events.ts` (the `DoH` tick) → change together.
- `86.54.11.1` appears in `server/dnsdist/dnsdist.conf` (the dns4eu fallback backend) and `server/ufw/before.rules` (the only `_dnsdist` WAN egress exception) → the ufw ACCEPT must land with the backend.
- An apt `.list` file's `signed-by=` path (`server/apt/dnsdist-21.list`, `server/apt/nodejs.list`) ↔ the key file under `server/apt/` (`dnsdist-21-pub.asc`, `nodesource-pub.asc`) + its `server/manifest` row → change together.
- The debug-log result vocabulary (`HH:MM:SS profile TYPE name result`) is produced by the five `debugLog` call sites in `server/dnsdist/dnsdist.conf` (:594, :600 `refused (limit)`; :608 `safesearch`; :615, :664-665 `blocked (<reason>)`/`ok`) and consumed by `colorDebugLine` (`commands/checks/debug-log.ts`, applied on a tty only) → a new or renamed result must land in both (unlisted results print plain — cosmetic, never wrong).
- The `server/links` row rules (`server/deploy.ts` `validLinkRow`: link name a direct child of `ctx.binDir`/`ctx.sbinDir`, target under `dirname(ctx.repoDir)` — `/opt/nxd/` — no `..` segment) are restated in the KI-04 Symlink Map schema (`docs/ki/server/04-operations-and-deploy.md` §1) and the owner docs (`docs/manual/01-manual.md` manifest/links, `docs/manual/02-reference.md` §Manifest ja linkit) → change together.
- The mobileconfig download is defined once: the file name `nxd_doh.mobileconfig` as `MOBILECONFIG_FILE` in `core/pure/doh.ts` and the `p-<16hex>` path shape as `validDlPath` in `core/pure/validate.ts` — every TS consumer uses them (`core/pure/format.ts`, `core/profiles/mobileconfig.ts`, `core/profiles/lifecycle.ts`, `core/system/status-page.ts`, `core/checks/probes.ts`, `commands/users/show-profile.ts`); the `server/caddy/Caddyfile` `@prof` `path_regexp` literal can't import the const → a name or shape change lands in all of them.
- The DynHost record hostname is a hard-coded literal in `core/system/dyndns.ts` (:105-107) — it stays hard-coded until roadmap item 7's per-host settings → a record-name change edits the literal.
- `server/cron/nxd`'s `>> /var/log/*.log` outputs + `ctx.deployLog` (`/var/log/nxd-deploy.log`) ↔ `server/system/logrotate-nxd`'s file list → change together.
- `safeTarget`'s SafeSearch name matchers (`server/dnsdist/dnsdist.conf`) ↔ `docs/ki/server/02-profiles-and-filtering.md` §5's engine table → change together.
- `collect-evidence.mts`'s `BIN` absolute-path table copies the same Debian merged-/usr tool paths `core/runtime/bin.ts` holds → a tool-path change lands in both files.

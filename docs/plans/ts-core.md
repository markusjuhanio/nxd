# Plan: server/ in TypeScript, shared core

Status: draft for owner review (2026-11-13). No code changed. This is a roadmap like `api-v1.md`, not a Planned-mode plan file: every step below is one later Planned task with its own plan file (`.agents/plans/`, sections checked by `check-plan.sh`), `verify-changes`, owner-approved commit and one `deploy`.

## Goal

All code under `server/` and `commands/` is TypeScript run by Node; no bash script remains. The reusable parts (validation, data files, Pi-hole access, running programs, output formatting) live in one shared core that the planned API (`docs/plans/api-v1.md`) and the web clients use later. Node becomes a required dependency on the server (`mini`, later the VPS) and on the owner's Mac.

Out of scope: dnsdist's Lua config (`server/dnsdist/dnsdist.conf`) and the Lua data files it reads (`data/users.lua`, `accounts.lua`, `limits.lua`, `debug.lua`, `safesearch.lua`) stay Lua; config files, the HTML template and the fonts stay as they are. Commands keep their names and their output.

## Facts this plan relies on

Verified this session (file read or command output):

- `dns/` has 64 shell files: 52 scripts under `dns/scripts/{check,system,users}` (7, 19, 26), 11 files under `dns/scripts/lib` (9 sourced `.inc`, 2 `.sh`), `dns/deploy.sh`; 2,573 lines of bash (`wc -l`).
- Callers outside the scripts: `dns/links` (39 `/usr/local/bin` commands, lines 1–39; 33 `/usr/local/sbin/*.sh|*.inc` links, lines 40–72; `deploy` → `/opt/nxd/repo/dns/deploy.sh`, line 73), `dns/cron/nxd:1-7,9` (line 8 is `pihole -g`), `dns/systemd/backup-disk.service:6`, `dns/systemd/save-admin-log.service:6-7`, internal calls through `/usr/local/sbin/*.sh` (e.g. `add-account.sh:32`, `add-user.sh:29-31`, `del-user.sh:15`).
- Deploy copies `dns/scripts/` as a dir entry (`dns/manifest:2`) with `rsync -rlpc --backup` and no `--delete` (`deploy.sh:85`), and only creates or repoints links, never removes them (`deploy.sh:130-133`). Files removed from the repo therefore stay on the server.
- Deploy re-executes itself from the repo after `git fetch` (`deploy.sh:20-23`) and checks every `*.sh` with `bash -n` (`deploy.sh:62-64`).
- `check`, `details`, `live` and `public-page` are now `/usr/local/bin` entries in `dns/links` (S8): `check`→`check-all.ts`, `details`→`check-details.ts`, `live`→`live.ts`, `public-page`→`public-page.ts`. Pre-S8 bindings, verified by owner `type` on mini (2026-11-16): `check` was aliased to `sudo check-all.sh`, `details` to `sudo check-details.sh`, `live` was already hashed at `/usr/local/bin/live` (bash `live.sh`), `public-page` was already `/usr/local/bin/public-page`. Resolved at S12: the owner deleted the `check`/`details` aliases and the deploy dropped the whole `/usr/local/sbin` compat block — `.sh`-named links no longer exist.
- The backup list (`backup-infra.sh:23-31`) lacked `etc/apt/sources.list.d`, `etc/apt/preferences.d` and `etc/apt/keyrings`; step S-1 adds them (Q19, decided before S0). Backups older than S-1 still need the dnsdist key fetched by hand (`docs/manual/05-recovery.md:65`).
- The Pi-hole API password was passed to `jq`/`curl` argv (`why.sh`, `pihole-client.sh`) — fixed pre-S0 (env + stdin); the TS core keeps secrets out of argv.
- Node on the Mac: fnm 1.39.0 + Node v26.13.1 already installed (verified 2026-11-13); `.node-version`, `package.json`, `tsconfig.json`, `core/`, `tests/` landed at S0.
- NodeSource apt (verified 2026-11-14 for S1a, fetched live): repo `https://deb.nodesource.com/node_26.x`, suite `nodistro`, component `main` (current manual-install doc uses deb822 `.sources`; the repo keeps the equivalent one-line `.list`); `InRelease` fields `Origin: . nodistro`, `Label: . nodistro`, `Suite/Codename: nodistro` — no usable `origin=`/`codename=` for unattended-upgrades, so the UU rule matches `site=deb.nodesource.com,component=main`; repo carries only `nodejs` (`26.13.1-1nodesource1` latest) and `nsolid`; `nodejs` Depends = `libatomic1 libc6 libgcc1 libstdc++6 python3 ca-certificates`, ships `/usr/bin/node`, bundles npm/npx (unused), `Provides`/`Conflicts: npm`; key `https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key` → fingerprint `6F71 F525 2828 41EE DAF8 51B4 2F59 B5F9 9B1B E0B4`, `gpg --verify` of the repo `InRelease` = good signature.
- nodejs.org (fetched 2026-11-13): v26 "Lithium" and v24 "Krypton" are LTS, v22 LTS, v20 EOL (2026-03-24), v27 Alpha. Type stripping is stable since v24.12.0 / v25.2.0 and on by default; it runs only erasable syntax (no `enum`, runtime `namespace`, parameter properties, import aliases), ignores `tsconfig.json`, refuses `.ts` under `node_modules`, and decides ESM/CJS like `.js` (`"type": "module"` in the nearest `package.json`). Recommended `tsconfig`: TypeScript ≥ 5.8, `erasableSyntaxOnly`, `verbatimModuleSyntax`, `module: nodenext`, `noEmit`.
- `node:sqlite` is stability 1.2 "Release candidate" in the v26 docs.
- S0 CHECK results on the Mac (Node v26.13.1, 2026-11-13): `node --check file.ts` accepts `.ts`; `node --test` discovers `tests/**/*.test.ts` with no flags; a `.ts` entry reached through a symlink runs with type stripping; a standalone `.mts` in `/tmp` without `package.json` runs. Shebang: `/usr/bin/node` does NOT exist on the Mac (fnm install) → entry points use `#!/usr/bin/env node`, which works on both Mac fnm and the server's `/usr/bin/node`.
- `node --check` on `.mts` uses module-syntax detection (verified S10, 2026-11-16, Node 26.13.1): a `.mts` with `import`/`export` passes with types stripped; an import-less `.mts` is routed to the CJS syntax check and fails on type annotations. `deploy.sh:59` globs `*.ts` only, so `.mts` is already skipped — S11 kept that glob (`deploy.ts` checks `*.ts` only; `collect-evidence.mts` stays covered by its own standalone checks). `tsconfig`/`eslint` `*.ts` globs do not match `.mts` either (`commands/**/*.mts` added to `include`, `files: ['**/*.ts', '**/*.mts']` in `eslint.config.js`).

Unsure (to check in the step that needs it):

- ~~How `check`, `details`, `live`, `public-page` were bound on `mini`~~ — resolved: see the Facts entry above (`type` output 2026-11-16: `check`/`details` were `sudo *.sh` aliases, `live`/`public-page` real bin files).
- Debian 13's own `nodejs` version. CHECK on `mini`: `apt-cache policy nodejs` EXPECT: a 20.x candidate (would rule it out: upstream EOL, no default type stripping).
- NodeSource repo details: resolved at S1a (2026-11-14) — see the NodeSource apt fact above.
- Node 26 and 24 end-of-life dates. CHECK: the "Details" link per version on nodejs.org/en/about/previous-releases.
- `sudo` drops `NODE_OPTIONS` (env_reset). CHECK on `mini`: `sudo sudo -V | sed -n '/preserve/,/^$/p'` EXPECT: `NODE_OPTIONS` not listed.

## Inventory

TS target keeps the path with `.ts` (so `dns/links` changes only the extension); sourced libraries move into the core. "Core" names refer to the layout below.

### dns/deploy.sh

| Script | Lines | Called by | TS target | Notes |
|---|---|---|---|---|
| `deploy.sh` | 137 | `links:77`, owner | `server/deploy.ts` | migrated in S11 — `deploy.ts` is live; `deploy.sh` was deleted at S12 and exists only inside pre-S11 commits' checkouts (the `deploy <commit>` rollback path runs it from there). Keeps status/dry-run/commit modes, manifest/links formats, `prev` restore, linters. New: `node --check` instead of `bash -n`, Node major check, `apt-install:<pkg>` action, delete-with-backup for dir entries, removal of stale links (Q13, Q14). Re-exec of the fetched version becomes a child `node` run of the repo's `deploy.ts`; a checked-out pre-TS commit has only `deploy.sh` (see Limits). |

### dns/scripts/lib (all become core except `live-sec.inc`; none keeps a CLI)

| File | Lines | Used by | Core target |
|---|---|---|---|
| `resolve-user.inc` | 26 | most user scripts | `core/pure/validate.ts` (`validName`, user id rule), `core/users/users.ts` (`resolveUser`) |
| `own-domains.inc` | 176 | allow/deny/del/show-domains, add/del-profile, del-user, del-account, sync-pihole-clients | `core/pihole/own-domains.ts` |
| `pihole-client.sh` | 41 | add-profile, del-profile, sync-pihole-clients | `core/pihole/api.ts` (fetch; password never in argv) |
| `stats.inc` | 28 | usage, trim-stats, public-stats, check, details, del-profile, set-stats | `core/dnsdist/stats.ts` |
| `ratelimit.inc` | 12 | check, details, usage | `core/dnsdist/ratelimit.ts` |
| `gravity.inc` | 11 | check, details | `core/checks/gravity.ts` |
| `check-since.inc` | 9 | check, details, check-ports | `core/checks/since.ts` |
| `check-extra.inc` | 41 | check | `core/checks/probes.ts` (DoH/DoT/DNS/DNSSEC probes, updates, listening ports, Caddy log window) |
| `check-extra2.inc` | 2 | check | `core/checks/machine.ts` |
| `check-doh-path.sh` | 3 | check (`links:47`) | `core/users/users.ts` |
| `live-sec.inc` | 35 | live | `commands/system/live.ts` (stream part) |

### dns/scripts/users

| Script | Lines | Command / caller | Writes | Core used |
|---|---|---|---|---|
| `add-account.sh` | 33 | `add-account` | accounts.lua, limits.lua (via rate-limit) | accounts, dnsdist/limits |
| `add-profile.sh` | 91 | `add-profile`, add-user | users.lua, Pi-hole client, profile file | users, dnsdist/dnsdist, profiles/mobileconfig, pihole/api, pihole/own-domains |
| `add-user.sh` | 34 | `add-user` | via add-profile, rate-limit | as add-profile |
| `allow-domain.sh` | 23 | `allow-domain` | gravity.db | pihole/own-domains, cli (confirm) |
| `deny-domain.sh` | 13 | `deny-domain` | gravity.db | pihole/own-domains |
| `del-domain.sh` | 12 | `del-domain` | gravity.db | pihole/own-domains |
| `show-domains.sh` | 35 | `show-domains` | – | pihole/own-domains |
| `del-account.sh` | 26 | `del-account` | accounts.lua, limits.lua, gravity.db | users, dnsdist/limits, pihole/own-domains |
| `del-profile.sh` | 35 | `del-profile`, del-user | users.lua, /srv/profile, uuid, Pi-hole client, stats, gravity.db | users, dnsdist/stats, pihole/* |
| `del-user.sh` | 22 | `del-user` | via del-profile, rate-limit | as del-profile |
| `rate-limit.sh` | 61 | `rate-limit`, add-account, add-user, del-*, show-* | limits.lua; restarts dnsdist for `ip` | dnsdist/limits, dnsdist/dnsdist |
| `rotate-doh-path.sh` | 23 | `rotate-doh-path` | users.lua, profile file | users, dnsdist/dnsdist, profiles/mobileconfig |
| `rotate-dot-name.sh` | 24 | `rotate-dot-name` | users.lua | users, dnsdist/dnsdist |
| `rotate-download-path.sh` | 20 | `rotate-download-path` | users.lua, /srv/profile | users, profiles/mobileconfig |
| `set-quota.sh` | 22 | `set-quota` | accounts.lua | accounts |
| `set-stats.sh` | 20 | `set-stats` | users.lua, stats | users, dnsdist/stats |
| `show-account.sh` | 34 | `show-account` | – | accounts, users, dnsdist/limits, format |
| `show-accounts.sh` | 23 | `show-accounts` | – | accounts, users, dnsdist/limits, format |
| `show-profile.sh` | 20 | `show-profile` | – | users, pihole/db |
| `show-user.sh` | 23 | `show-user` | – | users, dnsdist/limits, pihole/db |
| `show-users.sh` | 22 | `show-users` | – | users, dnsdist/limits, format |
| `sync-pihole-clients.sh` | 18 | `sync-pihole-clients` | Pi-hole clients, gravity.db | pihole/* |
| `update-all-profiles.sh` | 6 | `update-all-profiles`, cron `nxd:2` | profile files | users, profiles/mobileconfig (via update-profile) |
| `update-profile.sh` | 84 | `update-profile`, add/rotate scripts | /srv/profile, data/profiles/*.uuid | profiles/mobileconfig (plist render, `openssl smime` via execFile) |
| `usage.sh` | 55 | `usage` | – | dnsdist/stats, dnsdist/ratelimit, format |
| `who-ecs.sh` | 18 | `who-ecs` | – | validate, users, pihole/db |

### dns/scripts/check

| Script | Lines | Command / caller | TS notes |
|---|---|---|---|
| `check-all.sh` | 159 | `check` (binding unsure), `links:45` | reads file-check's first line (`check-all.sh:84`) → direct call into the file-check module |
| `check-details.sh` | 175 | `details` (binding unsure), `links:46` | own copy of the IP tagger (`check-details.sh:22-38`) → shared `core/checks/iptag.ts` |
| `check-ports.sh` | 7 | `check-ports`, check, details | `core/checks/ports.ts` + thin CLI |
| `debug-log.sh` | 15 | `debug-log` | `tail -F` stays an external program (stdio inherit) |
| `debug-user.sh` | 44 | `debug-user` | dnsdist/debug |
| `reset-logs.sh` | 7 | `reset-logs` | – |
| `why.sh` | 74 | `why` | pihole/api (fetch), `dig +tls` via execFile (Q9) |

### dns/scripts/system

| Script | Lines | Command / caller | TS notes |
|---|---|---|---|
| `backup-disk.sh` | 18 | `backup-disk`, `backup-disk.service:6` | mount/umount in `finally` plus SIGTERM/SIGINT handlers (Node does not run `finally` on a signal by default) |
| `backup-infra.sh` | 49 | `backup-infra` | same path list; `tar` → `age`/`gpg` piped child to child; gpg prompts on the tty as now |
| `build-public-page.sh` | 65 | `build-public-page` | template string replace instead of awk; template stays |
| `collect-evidence.sh` | 75 | Mac copy → `sudo bash /tmp/...` | `commands/system/collect-evidence.mts`, standalone: no imports from core (the server's copy is untrusted). Reaches the server with the `commands/` dir entry like today, but has no link and the Mac copy is the one run (Q18) |
| `commands.sh` | 100 | `commands` | text unchanged |
| `file-check.sh` | 42 | `file-check`, check, details, `save-admin-log.service:7` | `FC_DIR`/`FC_PATHS` env overrides (`file-check.sh:3-4`) become test-only parameters, not env (env must not steer a root tool) |
| `ip-tag.sh` | 19 | live (awk `getline`) | `core/checks/iptag.ts` (cached, in process) |
| `live.sh` | 81 | `live` (binding unsure) | children (`tail -F`, `journalctl -f`) read line by line with `readline`; all killed on exit |
| `ovh-dyn.sh` | 25 | cron `nxd:4` | credentials sent on stdin (`curl -K -`, as now) or by fetch (Q9); `HOST` stays hard-coded until the VPS per-host settings |
| `public-page.sh` | 21 | `public-page` (binding unsure) | – |
| `public-page.template.html` | 649 | build-public-page | unchanged (not a script) |
| `public-stats.sh` | 26 | cron `nxd:9` | dnsdist/stats |
| `restore-test.sh` | 122 | Mac, owner | `restore-test.ts`, run as `fnm exec --using=.node-version -- node ~/nxd/commands/system/restore-test.ts …`; consumer citations updated to the TS lines |
| `safesearch-update.sh` | 30 | cron `nxd:5` | dnsdist/safesearch; same sorted output so file-check stays quiet |
| `save-admin-log.sh` | 8 | `save-admin-log.service:6` | journalctl via execFile, append to auth.log |
| `sync-dnsdist-cert.sh` | 13 | `sync-dnsdist-cert`, cron `nxd:1` | dnsdist restart (existing behavior) |
| `trim-caddy-log.sh` | 12 | cron `nxd:3` | fs only: rotated Caddy logs with mtime > 1440 min, and the log2ram copies under `/var/hdd.log` (`trim-caddy-log.sh:8,11`) |
| `trim-stats.sh` | 15 | cron `nxd:6` | dnsdist/stats |
| `update-caddy.sh` | 42 | `update-caddy` | `sudo bash -c '. env files; caddy validate'` (`update-caddy.sh:25`) → parse both env files in TS, pass `env` to execFile |
| `update-check.sh` | 21 | cron `nxd:7` | GitHub release via fetch |

### Non-script files that change with the scripts

`server/links` (targets `.ts`; every `*.sh`/`*.inc` link name, `links:33` and `links:40-72`, dropped at the end), `server/cron/nxd` (paths), `server/systemd/backup-disk.service`, `server/systemd/save-admin-log.service`, `server/manifest` (core, `package.json`, Node apt files), `server/caddy/public-root.caddy:23` (comment names `public-stats.sh`).

## Core layout

Location is Q2. Shown as repo-root `core/`, deployed to `/opt/nxd/core/` so relative imports from `/opt/nxd/commands/**` resolve the same way as in the repo.

```
package.json          "type": "module", "engines": {"node": "26.x"}, devDependencies only (Q8); deployed to /opt/nxd/package.json
tsconfig.json         strict, erasableSyntaxOnly, verbatimModuleSyntax, module nodenext, noEmit, allowImportingTsExtensions
.node-version         26
core/
  runtime/            how a command runs — no business knowledge
    node.ts           Node major guard: refuses to run on another major
    context.ts        all server paths in one object; tests pass a temp-dir context (no env override)
    config.ts         config.env and /etc/*.env parser (KEY=VALUE only)
    exec.ts           run / pipe / stream wrappers over execFile and spawn; shell: false always; argv arrays; timeouts; injectable runner for tests
    bin.ts            absolute paths of every external program used (Q11)
    elevate.ts        `sudo <node> <real script path> args`, exit with the child's code (replaces `exec sudo "$0"`)
    cli.ts            usage errors, exit codes, (y/n) prompt, non-interactive confirm for internal callers and api-ctl
    fsx.ts            atomic write (temp in same dir, chown/chmod, rename), read-if-exists
  pure/               no node: imports, safe for the browser clients and the API
    validate.ts       validName, user id, account id, domain (own-domains.inc:59), ECS address (who-ecs.sh:8-9), qps, minutes
    model.ts          Account, User, Profile, Limit types; ECS numbering (add-profile.sh:37-49)
    format.ts         pad/printf widths, thousands (fmt), kfmt, pl, ago
  dnsdist/            dnsdist control + the files it reads or writes
    dnsdist.ts        check-config, restart
    limits.ts         limits.lua (rate-limit.sh:41-49), mode 640 root:_dnsdist
    debug.ts          debug.lua (debug-user.sh:24-37)
    safesearch.ts     safesearch.lua (safesearch-update.sh:10-22)
    ratelimit.ts      /run/dnsdist/ratelimit.stats reader
    stats.ts          /var/lib/nxd-stats sum/drop/trim, today
  pihole/
    api.ts            REST via fetch: login, clients, groups, search; logout in finally
    db.ts             gravity.db reads/writes (Q10)
    own-domains.ts    levels, groups, add/del/list/drop/link (own-domains.inc)
  accounts/
    accounts.ts       accounts.lua (add-account.sh:29-30, set-quota.sh:20)
  users/
    users.ts          users.lua: parse rows, write rows in the exact current line format (add-profile.sh:61), resolveUser
  profiles/
    mobileconfig.ts   mobileconfig render + openssl smime sign, uuid state
  checks/             since, gravity, ports, probes, machine, files (file-check), iptag, backup status
commands/**/X.ts   thin entry points: #!/usr/bin/env node, guard, elevate, parse args, call core, print
server/deploy.ts
```

Rules for root code (everything under `core/`, `commands/` and `server/`):

- Only `node:` built-ins at run time; no `node_modules` on the server; no `npm` on the server.
- External programs only through `core/runtime/exec.ts`: `execFile`/`spawn` with an argv array and `shell: false`; ✗`exec`, `execSync`, `shell: true`, string commands, `bash -c`, `sh -c`. Input validated in `core/pure/validate.ts` before it reaches argv, SQL or a path.
- Secrets never in argv or env of a child: passwords and credentials go through stdin or fetch bodies.
- Every failure exits non-zero with a lowercase message on stderr; a bash `|| true` becomes an explicit `allowFail` in the call, so the choice stays visible.
- Output byte-identical to the bash version unless the step's plan lists the change (Q12).

### exec.ts API

Contract every step copies (owner-approved at S0; `core/runtime/exec.ts` implements it).

```ts
type StdioOpt = 'capture' | 'inherit' | 'ignore';   // stderr also takes 'merge' (= 2>&1)

run(argv: string[], opts?: RunOptions): Promise<RunResult>
// RunResult { stdout, stderr, code: number|null, signal }
// RunOptions { input?: string|Uint8Array (child stdin then EOF — THE secrets
//   channel), env? (merged over process.env, ephemeral), cwd?, timeoutMs?=0
//   (no wrapper timeout; tools keep argv limits), killAfterMs?=5000,
//   allowFail?, stdin?='ignore', stdout?='capture', stderr?='inherit',
//   maxBufferBytes? (per captured stream; unset = no cap, over-limit kills
//   loudly — never silent truncation), allowShell?=false, runner? (test injection) }

pipe(stages: readonly string[][], opts?: PipeOptions): Promise<PipeResult>
// stage[i].stdout → stage[i+1].stdin; stages.length >= 2
// PipeResult { last: RunResult, stages: {code, signal, stderr}[] }
// PipeOptions adds first?.stdin, last?.stdout, pipefail?=false (bash default:
// last stage only; true = rightmost failing stage, bash parity), allowShell?=false

stream(argv: string[], opts: StreamOptions): StreamHandle
// synchronous; StreamOptions { onLine, onStderr?, stderr?='inherit', env?,
//   cwd?, killOnExit?=true, allowShell?=false }; StreamHandle { pid, kill(signal?), closed }
```

- argv arrays only; `argv[0]` whose lowercased basename ∈ {sh, bash, dash, zsh, ksh, fish, ash, csh, tcsh} is rejected outright, whatever the args — this also covers stdin-fed shells (`bash`, `bash -s`), case variants (`BASH`) and every `-c`/operand/option form. `allowShell: true` (on run/pipe/stream opts) is the explicit escape hatch for known cases — no current caller needs it (deploy.ts's `bash -n` loop was removed at S12); a pre-TS `deploy.sh` rollback execs the script directly and needs none. Launcher-wrapped forms (`env bash`, `sudo bash`) are not unwrapped — convention + review covers them.
- Secrets reach a child only via `input` (stdin, then EOF) or a fetch body — never argv or env. Config values are never written into `process.env`.
- Failure: non-zero exit or signal rejects `ExecError` (lowercase message, `timedOut`, `stage` for pipe). `allowFail` mirrors `|| true` — exit codes/signals only; spawn errors, timeouts and output-limit kills always reject. In `pipe`, operational failures (spawn/timeout/limit) on ANY stage reject; exit-status failures follow bash pipefail rules.

## Node: install and pin

| Where | How (recommended, Q3–Q6) | Pin |
|---|---|---|
| Server, normal | NodeSource apt repo for one major, files in the repo like dnsdist: `server/apt/nodejs.list` (`node_26.x nodistro`), `server/apt/nodejs.pref` (`Pin: origin deb.nodesource.com`, priority 600 — origin pin, not `version 26.*`, so a future Debian 26.x cannot tie/win; decided at S1a), `server/apt/53unattended-nodejs` (`site=deb.nodesource.com,component=main`), the public key `server/apt/nodesource-pub.asc` (fingerprint `6F71…E0B4`, verified against the repo's `InRelease` at S1a) | major by repo + pref; patch updates by unattended-upgrades |
| Server, deploy check | `deploy.ts` (and `node --version` in the bash deploy from S1b on) refuses when the major differs from `package.json` engines | |
| Every script | `core/runtime/node.ts` guard at start | |
| Mac | fnm (installed with `brew install fnm`), version from the repo `.node-version`; interactive shells via `fnm env`, non-interactive runs via `fnm exec --using=.node-version -- node <file>` | `.node-version` |
| Repo | `.node-version`, `package.json` `engines` | |

The major appears in 5 places (apt list, engines, `.node-version`, `core/runtime/node.ts`, docs) → one Repo checklist line.

Fresh server (before any TS tool can run, so typed by the owner as in `05-recovery.md:65` today):

1. `apt install git` (+ the existing package list), clone the repo to `/opt/nxd/repo`.
2. Install the key, list and pref from the clone by hand (`install -m 644 /opt/nxd/repo/server/apt/<file> <target>`), check the key fingerprint, `apt-get update`, `apt-get install nodejs`.
3. `sudo node /opt/nxd/repo/server/deploy.ts` (no `deploy` link yet); from then on `deploy`.

Restore from backup: Node is installed (steps 1–2 above) before `cp -a etc … /`, because the restored `/etc/cron.d/nxd` runs TS every minute. The apt repo dirs are already in the backup list (S-1), so backups from then on carry them.

Mac fresh (Mac lost): `brew install fnm`, clone the repo, `fnm install` in the repo root (reads `.node-version`), `npm ci` (devDependencies only, if Q8 = yes); `restore-test.ts` needs only Node, gpg/age, tar, unzip.

## Deploy, backup and restore without bash

- **Deploy**: `deploy.ts` runs as root through `core/runtime/elevate.ts`, keeps the manifest and links formats, the `prev` snapshot and the automatic restore on a failed linter. Checks before copying: `node --check` on every `.ts` under `server/`, `commands/` and `core/` (pending the CHECK above), `visudo -cf`, list and Pi-hole settings patterns (`deploy.sh:70-79`), Node major. New (Q13, Q14): a dir entry deletes files that left the repo, after copying them to `prev`; symlinks in `/usr/local/{bin,sbin}` that point into `/opt/nxd/` and are not in `server/links` are removed and each one printed; `apt-install:<pkg>` action. Every removal is printed before the `(y/n)` prompt (ACTION-SAFE).
- **Switch-over (S11)**: commit adds `deploy.ts`, a manifest file row installing it to `/opt/nxd/dns/deploy.ts`, and points `links:77` at the deployed copy while `deploy.sh` still exists — the clone path would dangle whenever a pre-S11 commit is checked out. The owner runs `deploy` once: bash deploy copies, then repoints the link at its end (`deploy.sh:132`). `deploy status` afterwards runs the TS version. `deploy.sh` was removed in S12 by the TS deploy — it now exists only inside pre-S11 commits.
- **Backup**: `backup-infra.ts` (manual gpg, automatic age) and `backup-disk.ts` (mount, run, prune > 7 days, `backup.status`) keep paths, file names, status file formats (`backup.status`, `manual-backup.status`) and the "passphrase only at gpg's prompt" rule. Pipes are child-to-child streams (`tar` stdout → `age`/`gpg` stdin), no shell.
- **Restore test**: `restore-test.ts` on the Mac, same PASS/FAIL/INFO lines and consumer citations, migrated in the same step as backup-infra (Repo checklist coupling).
- **Restore runbook**: still owner-typed commands (`age -d … | tar xz`, `cp -a`), which are typed shell commands, not scripts. Changes: Node install step first; `restore-test` command line; deploy without link on a fresh clone.

## Tests

- Runner: `node --test` (built in). Type check: `npx tsc --noEmit` with `typescript` and `@types/node` as devDependencies on the Mac only (Q8). Both are new lines in `docs/ki/conventions.md` → Local checks.
- Placement: tests must not be deployed (the `commands/` dir entry copies everything), so not next to the entry points (Q21).
- Unit tests for `core/pure` and the lua data modules (`core/{accounts,users,dnsdist}`) against invented fixtures (`a3f9c1_liisa` style); writers are tested for exact line format and file mode.
- Command tests: each entry point runs against a temp-dir context with the injectable runner from `core/runtime/exec.ts`, which records every argv and returns canned output; expected output strings cite the bash line that produced them (SOURCE-BOUND), so the TS version matches today's output. Citations name the commit as well (`<hash>:dns/scripts/…:<line>`, the last commit before the script's step), so they stay checkable with `git show` after S12 deletes the bash files.
- Workflow TESTS rule unchanged: writes only in a temp copy, `git status --short` before and after, `TZ` pinned in tests (`date -d "N days ago"` math in stats/usage).
- Server comparison (owner, per step, before the bash version is deleted): for read-only commands, run old and new side by side on `mini` and compare with `diff` locally (output can hold secrets, e.g. `show-profile`; never pasted).
- Not possible on the Mac: running the bash originals for a differential test (they need GNU grep `-P`, `sed -i`, `date -d`, `stat -c`), unless Q17 = Debian container.

## Migration order

Each step: one commit on `main`, one `deploy` (then `file-check accept` → `check`), bash originals stayed on the server until S12, which kept `deploy <previous commit>` working as the rollback; a `/usr/local/sbin/X.sh` link kept pointing at the bash file while any bash caller still used it. DNS traffic never runs through these scripts (Caddy → dnsdist → Pi-hole → unbound); the only service restarts are the ones the bash versions already do (dnsdist in `sync-dnsdist-cert`, `rate-limit ip`). Each core module lands in the first step whose commands need it (e.g. S2: `core/data/*`, `core/stats.ts`, `core/checks/ratelimit.ts`, `core/pure/format.ts`, `core/pihole/db.ts`, the read part of `core/pihole/own-domains.ts`; S6: its write part); a command never moves before its core modules. Exception: `save-admin-log.sh` is not a valid rollback — the cursor→time-window fix exists only in `save-admin-log.ts` (journald ordering fix, `.agents/plans/2026-11-14-journald-ordering-fix.md`); the `.sh` still uses `--cursor-file`.

| Step | Content | Owner command after deploy | Service risk |
|---|---|---|---|
| S-1 | backup apt dirs (pre-S0, plan `.agents/plans/2026-11-13-backup-apt-dirs.md`): `etc/apt/{sources.list.d,preferences.d,keyrings}` in `backup-infra.sh`, `restore-test.sh` info lines, KI-04 + `docs/manual/05-recovery.md` | `deploy`; `sudo backup-infra`; `restore-test` on the new .gpg | backups |
| S0 | Mac only: fnm + Node from `.node-version`, `package.json`, lock file, `tsconfig.json`, `.node-version`, `core/pure`, `core/exec.ts`, `core/node.ts`, test setup; conventions Local checks | none (deploy: not needed) | none |
| S0b | Mac only: Prettier + ESLint devDeps (`typescript-eslint` type-checked + `eslint-plugin-perfectionist` + `eslint-config-prettier`), `eslint.config.js`, `.prettierrc.json`, `.prettierignore`, `.vscode/`; conventions Rules style bullets + Local checks format/lint commands (plan `.agents/plans/2026-11-13-s0b-format-lint.md`) | none (deploy: not needed) | none |
| S1a | Node on the server, apt only: `dns/apt/` Node files in the manifest and the `apt-install:nodejs` action in `deploy.sh`. No `node` call anywhere yet: bash deploy's checks run before copying (`deploy.sh:53-79`) and actions after it (`deploy.sh:116-128`), so Node exists only at the end of this run | `deploy`; `node --version` | none (apt) |
| S1b | `node --check` and the Node major check in `deploy.sh` pre-flight; manifest lines for `core/` and `package.json` | `deploy` | none |
| S2 | read-only commands: `commands`, `show-users`, `show-user`, `show-account(s)`, `show-profile`, `who-ecs`, `show-domains`, `usage`, `check-ports`, `reset-logs`, `debug-log` | each command once, compare with `.sh` | none |
| S3 | jobs without service impact: `trim-stats`, `trim-caddy-log`, `public-stats`, `update-check`, `save-admin-log`, `file-check` (cron and systemd paths in the same commit) | run each once by path; `check` | log retention: verify next hour |
| S4a | `safesearch-update` (cron `nxd:5`) | run once by path (`no change` expected); `check` | kids SafeSearch |
| S4b | `ovh-dyn` (cron `nxd:4`) | run once by path in a terminal (`ovh dynhost ok: …`); `check` | DynHost record |
| S4c | `sync-dnsdist-cert` (cron `nxd:1`) | `sync-dnsdist-cert`; `check` (DoT cert row) | dnsdist restart, as today |
| S4d | `update-profile` + `update-all-profiles` (cron `nxd:2`) | `update-profile` on a test profile; `check` (Profiles row) | iOS profiles |
| S4e | `update-caddy` | `update-caddy --build-only`; the real swap only when a Caddy update is due, then `check` | Caddy binary swap (restore of `caddy.prev` on failure, `update-caddy.sh:34-41`) |
| S5 | simple writers: `rate-limit`, `set-quota`, `set-stats`, `debug-user`, `add-account`, `public-page`, `build-public-page` | test account round trip | dnsdist reload of limits |
| S6 | Pi-hole writers: `core/pihole/api.ts`, write part of `core/pihole/own-domains.ts`, `del-account` (uses `own_drop`, `del-account.sh:22-24`), `allow-domain`, `deny-domain`, `del-domain`, `sync-pihole-clients` | rule round trip on the test account, `why` | filtering of that account |
| S7 | profile lifecycle: `add-profile`, `add-user`, `del-profile`, `del-user`, `rotate-*` | full round trip on a test user, then delete it (Action Guard: never on a profile serving a LAN device) | new profiles only |
| S7b | `core/` regroup by component and record (plan `.agents/plans/2026-11-16-s7b-core-regroup.md`): files move into `runtime/`, `dnsdist/`, `accounts/`, `users/`, `profiles/`, `checks/`; imports and path comments only, tests mirror the layout. Old copies of moved files stay in `/opt/nxd/core/` (deploy never deletes — `deploy.sh:85` `rsync` has no `--delete`) and are removed at S11 (owner decision 2026-11-16) | deploy, `deploy status`, import check, `file-check accept`, `check` | none |
| S8 | `why`, `check`, `details`, `live` (+ `check`/`details`/`live`/`public-page` into `dns/links`). Updates row: refresh the update snapshot when /etc/pihole/versions or the caddy binary is newer than its TS= (option 2 from the 2026-11-14 investigation; check runs as root via the sudo alias, so no prompt guard needed). | each once, compare with `.sh` | none |
| S9 | `backup-infra`, `backup-disk` (+ service unit), `restore-test` (Mac) | `sudo backup-infra`, restore-test on the Mac; next night `check` | backups |
| S10 | `collect-evidence.mts` (no link; the Mac copy is the one run) | manual "Epäilty murto" step 3 test | none |
| S11 | `deploy.ts`, link switch | `deploy`, then `deploy status` | deploy itself |
| S12 | **done** — deleted all 64 `.sh`/`.inc` files, the whole `/usr/local/sbin` `.sh`/`.inc` link block + the `update-caddy.sh` alias, `bash -n`/`bin.bash` references and `dns/scripts/lib/`; cron calls the `.ts` paths directly; 18 usage/message strings now use bare command names; TS deploy removed the files and stale links on the server | `deploy` (review removal list), `file-check accept`, `check`, rollback probe | none |
| S13 | command logic into `core/<topic>/` (decision `docs/plans/decisions/2026-11-16-dns-folder-layout.md`): entry-point bodies move to core functions, starting with the commands that import each other (`add-user`, `del-user`, `update-all-profiles`); command files become thin wrappers; tests move to `tests/core/<topic>/`. Before API v1 so `api-ctl` calls `core/`. **S13a done** — all 26 `dns/scripts/users/*.ts` bodies moved verbatim into `core/{accounts,dnsdist,pihole,profiles,users}/`; each command file is a thin `main = <fn>` wrapper; the three command→command edges (`add-user`→`add-profile`+`rate-limit`, `del-user`→`del-profile`, `update-all-profiles`→`update-profile`) call core functions in-process; the duplicated exit-code idiom became `execCode` in `core/runtime/exec.ts`; tests split into `tests/core/<topic>/<cmd>.test.ts` + `tests/dns/scripts/delegation.test.ts`. **S13b done** — the 15 `dns/scripts/system/` bodies moved to `core/system/`; `collect-evidence.mts` stays standalone, `file-check`/`trim-stats` stay arg-mapping wrappers; `backup-disk` spawns `backup-infra` via `ctx.binDir`; `check-all` reads `updateCheck`/`UpdateFetch` from `core/system/`. S13c `check/` done — the 7 `dns/scripts/check/` bodies moved to `core/checks/`; `entry.test.ts` fully consumed and deleted | each command once, compare output with before | none |
| S14 | layout + rename (same decision): commands → top-level `commands/` (server `/opt/nxd/commands/` — relative imports into `core/` keep working, ts-core.md:136); `dns/` → `server/` in the repo only, `/opt/nxd/dns/` stays for configs. Every command path changes: `links` targets, cron, systemd units, manifest (`commands/` line added, `dns/scripts/` line removed), `context.ts` file-check paths, `deploy.ts`/`deploy` link self-path, `.gitignore`, `.prettierignore`, `tsconfig.json`, docs/KI; leftover `/opt/nxd/dns/scripts/` cleanup (decision report open question) | `deploy`, run a few commands by name and by path, `file-check accept`, `check` | none |

Docs for each step go into that step's commit (KI module first, then owner docs via `update-docs`), so the docs always match what is deployed.

## Conventions, KI and owner docs changes

| File | Change | Step |
|---|---|---|
| `docs/ki/conventions.md` | Project: `server/` + `commands/` = TypeScript (Node 26) + Lua + config; core as shared code. Rules: execFile-only rule, no runtime deps, secrets not in argv/env. Local checks: `npm ci`, `npx tsc --noEmit`, `node --test`, `node --check`; drop `bash -n`/`shellcheck` at S12; Never run: `deploy.ts` and entry points as before. Threat model: replace the `set -e` line with the TS error convention. Repo checklist: rename `commands.sh`/`backup-infra.sh`/`restore-test.sh` lines; add Node major (5 places), `users.lua` line format shared by core writer, dnsdist parser and remaining bash readers, file-check first line read by check, sbin link kept while a bash caller exists, tests outside deployed dirs, standalone `collect-evidence.mts` imports nothing | S0, then each step |
| `docs/ki/dns/06-conventions.md` | rewrite: TS entry point shape, elevation, validation in `core/pure/validate.ts`, registration (manifest/links, exec bit, shebang), Mac-side exceptions | S2, S10, S12 |
| `docs/ki/dns/04-operations-and-deploy.md` | deploy engine, package sources (NodeSource), schedules table paths, backup, runbook §4 (Node first) | S1a, S1b, S3, S4a–S4e, S9, S11 |
| `docs/ki/dns/05-monitoring-and-cli.md`, `01`, `02`, `03`, `README.md` | `related_files` and script paths (lines with `.sh`, `.inc` or `bash`: 26, 1, 15, 6, 1); `05` line 81 also says collect-evidence is never deployed, which is wrong today (`server/manifest:3` copies all of `commands/`) → corrected in S10 | per step |
| new `docs/ki/core/` (or in dns, Q20) + `docs/ki/README.md` | core modules, rules for root code | S0 |
| `docs/plans/api-v1.md` | `api-ctl` becomes TS calling core directly; "validated again in bash" → core; open question 4 answered here | S0 |
| `~/agent-setup/skills/scan-infra/SKILL.md` | `*.sh`/`deploy.sh`/`bash -n` → TS files, execFile rule | S12 |
| `docs/manual/01-manual.md` | component summary: Node (S1a); sections `collect-evidence.mts` (`sudo node`, S10 — done), `deploy: tarkistus ja palautus` (`bash -n`, line 262, S1b/S11), `ovh-dyn.sh` (line 275, S4b), `SafeSearch-päivitys` (line 283, S4a) | per step |
| `docs/manual/02-reference.md` | Komennot (paths), Tiedostot, Repo ja deploy (`bash -n` text at line 596), schedules | per step |
| `docs/manual/03-troubleshooting.md` | 1 hit | when touched |
| `docs/manual/04-incident.md` | collect-evidence command (`sudo node /tmp/collect-evidence.mts`) | S10 |
| `docs/manual/05-recovery.md` | Node before restore, `restore-test` command, fresh-clone deploy | S1a, S9, S11 |
| `docs/manual/06-technologies.md` | Node/TypeScript section | S1a |

Owner docs stay Finnish (`docs/ki/conventions.md` → Owner docs).

## Limits

- Rollback to a commit from before S11 runs that commit's `deploy.sh` with bash; bash stays installed on Debian anyway, but "no bash" holds only for the current tree, not for old commits.
- `collect-evidence` trusts the server's `node` binary, as it trusts the server's `bash` today; `dpkg --verify` inside it covers the `nodejs` package files.
- `~/agent-setup/scripts/*.sh` (agent tooling, Stop hook) and owner-side shell config (e.g. `~/.bashrc`, `home/markus/test-dot.sh` in the backup list) are outside `server/`; this plan does not touch them (Q1).
- Lua data files stay Lua; moving them to JSON (for the API) needs dnsdist.conf changes and is not part of this plan.
- Byte-identical output is checked by tests against the bash source and by the owner on the server; a difference the tests do not cover shows only in use.
- NodeSource is a third party in the server's apt trust chain (as PowerDNS is for dnsdist).
- No differential test of bash vs TS on the Mac unless Q17.

## Questions for the owner — all decided 2026-11-13 (recommendations accepted; Q6 and Q19 changed by owner)

1. Scope: convert `~/agent-setup/scripts/*.sh` too, or keep them bash (not in `dns/`, run by the agent hook)? Recommendation: keep.
2. Core location: repo-root `core/` (new top-level folder, deployed to `/opt/nxd/core/`, shared with `api/` and `clients/`) or `dns/core/`? Recommendation: root `core/`.
3. Node major: 26 LTS or 24 LTS? Recommendation: 26 (newest LTS; check both EOL dates first).
4. Server Node source: NodeSource apt (pinned major, unattended patches), nodejs.org tarball (exact version, manual updates, SHASUMS check), or Debian's package (likely 20.x, excluded if the CHECK confirms)? Recommendation: NodeSource.
5. Node patch updates on the server: automatic through unattended-upgrades (like dnsdist) or manual? Recommendation: automatic.
6. Mac Node: DECIDED — fnm (installed with Homebrew) reading the repo `.node-version`; not Homebrew `node@26`.
7. Run TS directly with Node's type stripping (no build, no `dist/`) or build with `tsc` and deploy JS? Recommendation: type stripping.
8. Allow `typescript` and `@types/node` as Mac-only devDependencies (lock file committed, never deployed)? Without them there is no type check. Recommendation: yes.
9. Network tools: keep `curl`, `dig`, `openssl s_client` through execFile, or replace with `fetch`/`node:https`, `node:dns`, `node:tls`? Recommendation: HTTP (Pi-hole API, GitHub, OVH) → built-ins (drops `jq`/`curl`, password leaves argv); `dig` and `openssl` stay execFile for now.
10. gravity.db: `pihole-FTL sqlite3` through execFile with SQL on stdin (same as today), or `node:sqlite` with prepared statements (release candidate)? Recommendation: `pihole-FTL sqlite3` now, revisit when `node:sqlite` is stable.
11. External programs by absolute path (table in `core/bin.ts`) or by `PATH`? Recommendation: absolute paths.
12. Output: byte-identical to bash except changes listed per step, or free to change? Recommendation: identical.
13. Deploy cleanup: may `deploy.ts` delete files that left the repo (dir entries, with copy to `prev`) and remove stale `/opt/nxd/` links not in `dns/links`, printing each before `(y/n)`? Recommendation: yes.
14. S1a as one command: add an `apt-install:nodejs` action to `deploy.sh`, or install Node by hand after deploy? Recommendation: deploy action.
15. Command bindings: move `check`, `details`, `live`, `public-page` into `dns/links` (after the CHECK shows how they are bound now)? Recommendation: yes.
16. Step size: groups as in the migration table (service-impacting jobs S4a–S4e one per deploy), or one script per step everywhere? Recommendation: groups.
17. Differential tests: golden tests only, or also a Debian container on the Mac to run bash and TS on the same fixtures? Recommendation: golden tests only (no container tooling on the Mac today).
18. collect-evidence: standalone `.mts` run with the server's `node` (accepting the trust point in Limits), or keep it as the one bash exception? Recommendation: `.mts`.
19. Backup list: DECIDED — yes, done before S0 as step S-1 (`.agents/plans/2026-11-13-backup-apt-dirs.md`); S9 keeps them.
20. KI home for the core: new domain `docs/ki/core/` or a module inside `docs/ki/dns/`? Recommendation: `docs/ki/core/`.
21. Test placement: a repo-root `tests/` folder (new top-level folder) or an exclude rule in deploy for `*.test.ts`? Recommendation: `tests/`.

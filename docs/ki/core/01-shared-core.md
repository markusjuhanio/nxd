---
id: KI-CORE-01
domain: core
category: architecture
tags: [typescript, node, exec, validate, format]
related_files:
  - core/runtime/errors.ts
  - core/runtime/exec.ts
  - core/runtime/node.ts
  - core/runtime/cli.ts
  - core/runtime/context.ts
  - core/profiles/lifecycle.ts
  - core/profiles/mobileconfig.ts
  - core/runtime/elevate.ts
  - core/runtime/bin.ts
  - core/runtime/config.ts
  - core/runtime/fsx.ts
  - core/runtime/signals.ts
  - core/dnsdist/
  - core/accounts/
  - core/users/
  - core/checks/
  - core/pihole/
  - core/system/
  - core/pure/validate.ts
  - core/pure/model.ts
  - core/pure/format.ts
  - package.json
  - tsconfig.json
  - .node-version
  - eslint.config.js
  - .prettierrc.json
  - .prettierignore
  - tests/
---

# Shared core

Extends `docs/ki/conventions.md` → Rules (the TS rule) and → Repo checklist (Node pin, `core/pure` port coupling).

## Runtime model

- TypeScript run directly by Node 26 type stripping — no build, no `dist/`; erasable syntax only (no `enum`, runtime `namespace`, parameter properties, import aliases). `tsconfig.json`: `strict`, `erasableSyntaxOnly`, `verbatimModuleSyntax`, `module`/`moduleResolution: nodenext`, `noEmit`, `allowImportingTsExtensions`.
- Run time uses `node:` built-ins only; no runtime dependencies, no `node_modules` on the server. `typescript` + `@types/node` + the lint/format tooling (Prettier, ESLint — conventions.md → Rules) are Mac-only devDependencies.
- Node major pin (26) lives in `package.json` engines, `.node-version`, `core/runtime/node.ts` (`NODE_MAJOR`), `server/apt/nodejs.list` (`node_26.x`) and docs — change together (Repo checklist).
- Entry points are `.ts` files under `commands/**` (`core/` later serves `api/`): shebang `#!/usr/bin/env node` (works on Mac fnm and server `/usr/bin/node`), executable, then the main-module guard + `runEntry` preamble. Since S13 most commands are additionally thin wrappers — `export const main = <core fn>` delegating to `core/<topic>/<cmd>.ts` (0 `users/`, 13 `system/`, 7 `checks/` left after core/commands step 4; the split converts them one per step); the non-delegating entry files are `who-ecs.ts` (real `main` calling `core/users/ecs.ts`, step 0), the six read commands `show-users`/`show-user`/`show-profile`/`show-account`/`show-accounts`/`usage` and the eleven users/profiles write commands (real mains calling typed `core/users/lifecycle.ts`/`core/profiles/lifecycle.ts`/`core/dnsdist/limits.ts`/`core/profiles/mobileconfig.ts` functions, steps 1–2), the five own-domain/Pi-hole commands `allow-domain`/`deny-domain`/`del-domain`/`show-domains`/`sync-pihole-clients` (real mains calling typed `core/pihole/own-domains.ts`/`core/pihole/clients.ts` functions, step 3), the three account commands `add-account`/`set-quota`/`del-account` (real mains calling typed `core/accounts/lifecycle.ts` functions, step 4), `file-check.ts`/`trim-stats.ts` (arg-mapping wrappers), `collect-evidence.mts` (standalone) and `server/deploy.ts` (deploy engine, outside the command migration):

  ```ts
  if (isMainModule(import.meta.url)) {
    await runEntry({ main, needsRoot: true });
  }
  ```

  `runEntry` (`core/runtime/cli.ts`) runs `assertNodeMajor()`, sudo re-exec via `core/runtime/elevate.ts` when `needsRoot` and euid ≠ 0, then `runMain(main, serverContext, argv.slice(2), stdio)` → `process.exit(code)`. `runMain` is the one error → exit-code mapping every command goes through: a thrown `NxdError` or other value prints `errText` to stderr and exits 1; a thrown `ExecError` exits the child's own code (the bash `set -e` status; messages stay lowercase). Command tests call `runMain` directly. `isMainModule` compares realpaths so the `/usr/local/bin` symlink form counts; the guard keeps `main` importable by tests without running the command. `needsRoot: false` commands: `commands` and `restore-test` (Mac-side).
- Deployment (S1b): `server/manifest` copies `core/` → `/opt/nxd/core/` and `package.json` → `/opt/nxd/package.json`; the `"type": "module"` marker must sit at `/opt/nxd/` so deployed `.ts` files resolve as ESM. `deploy.ts` pre-flight runs `node --check` on `.ts` under `server/`+`commands/`+`core/` and `runEntry` checks the Node major against `NODE_MAJOR` (26, pinned with `engines` — Repo checklist).
- `core/pure/` has no `node:` imports — safe for the browser clients and the API.

## Layout

- `runtime/` — how a command runs (entry-point preamble, context, exec, bin, elevation, fs helpers, Node guard, env-file parsing, signal traps); no business knowledge.
- `pure/` — no `node:` imports; safe for the browser clients and the API.
- One folder per server program it controls and the files that program reads or writes: `dnsdist/` (dnsdist service + `limits.lua`, `debug.lua`, `safesearch.lua`, `ratelimit.stats`, `/var/lib/nxd-stats`), `pihole/` (REST API, gravity.db, own-domain rules).
- One folder per business record: `accounts/` (accounts.lua), `users/` (users.lua), `profiles/` (mobileconfig render + uuid state). `users.lua` is a business record even though dnsdist reads it.
- `checks/` — helpers for `check`, `details` and `live` (check window, file-check snapshot/diff, gravity, ports, probes, machine, iptag, backup status) and the moved `dns/scripts/check/` command modules (S13c).
- `system/` — the moved `dns/scripts/system/` command bodies (S13b): backups, update/publish jobs, cert/log maintenance, `commands`, `live`, `restore-test`. `collect-evidence.mts` stays out — it must import nothing but `node:` builtins.
- Tests mirror the core path under `tests/core/` (`core/dnsdist/limits.ts` → `tests/core/dnsdist/limits.test.ts`); they are not deployed, so they cannot sit next to the sources.

## Modules

| File | Contents | Ported from |
|---|---|---|
| `core/runtime/node.ts` | `NODE_MAJOR`, `nodeMajorOk`, `assertNodeMajor` | Node install and pin — `docs/ki/conventions.md` → Repo checklist (origin: ts-core migration) |
| `core/runtime/context.ts` | `ServerContext` (all server paths + `nowMs`/`runner`/`piFetch`/`dohProbe`/`sleep` test hooks) and the production `serverContext` | S2 commands' hardcoded paths; S4a `safesearch-update.sh:6`; S4b `ovh-dyn.sh:4,8`; S4c `sync-dnsdist-cert.sh:6-7`; S4d `update-profile.sh:14-15,79`; S4e `update-caddy.sh:25`; S5 `rate-limit.sh`/`debug-user.sh`/`public-page.sh`/`build-public-page.sh` paths (`dnsdistConf`, `publicBuiltDir`, `publicFontsDir`, `publicPageTemplate`); S6 `pihole-client.sh:8` (`piholeApiPass`); S9 `backup-infra.sh:5,32,34,42-43`/`backup-disk.sh:4` (`backupMountDir`, `backupOutDir`, `backupRecipient`, `backupRoot`) |
| `core/runtime/config.ts` | `parseEnvFile` — `KEY=VALUE` subset of `KEY=value` env files | `server/config.env`, `/etc/ovh-dynhost.env`, `/etc/caddy/ovh.env` readers |
| `core/runtime/exec.ts` | the only way root code starts external programs: `run`, `pipe`, `stream`, `ExecError`, `execCode` (the bash `$?` mapping — `err.code ?? (signal ? 128+signo : 1)`), injectable `Runner` (tests fake children) | contract: this row and the Failure semantics below (origin: ts-core migration) |
| `core/runtime/bin.ts` | `bin` — absolute paths of external programs (`/usr/bin/{grep,journalctl,pihole-FTL,sudo,tail}` S2-verified; S3 adds `awk`, `caddy`, `find`, `sha256sum`, `xargs`; S4a adds `dig`; S4b adds `getent`, `ip`, `logger`, `ping`; S4c adds `chown`, `install`, `systemctl`; S4d adds `openssl` — same merged-`/usr` class; S4e adds `cp`, `xcaddy` — `/usr/bin/cp` and `/home/markus/go/bin/xcaddy`, owner `command -v` 2026-11-15; S5 adds `dnsdist` — `/usr/bin/dnsdist`, owner `command -v` 2026-11-15; S6 adds `pihole` — `/usr/local/bin/pihole`, the reloadlists/gravity CLI already used by `server/cron/nxd:8`; S8 adds `clear`, `df`, `du`, `free`, `ps`, `sensors`, `ss`, `top`, `wg`, `smartctl` — `/usr/sbin/smartctl`, the rest `/usr/bin/*`, owner `command -v` on mini 2026-11-16; S9 adds `age`, `aptMark`, `crontab`, `dpkg`, `gpg`, `mount`, `mountpoint`, `nmcli`, `rsync`, `tar`, `ufw`, `umount`, `uname`, `unbound` — `/usr/sbin/{ufw,unbound}`, the rest `/usr/bin/*`, owner `command -v` on mini 2026-11-16; S11 adds `aptGet`, `git`, `sshd`, `stat`, `unboundCheckconf`, `visudo` — `/usr/sbin/{sshd,unbound-checkconf,visudo}`, the rest `/usr/bin/*`), verified on `mini` | PATH lookups in the bash originals |
| `core/runtime/elevate.ts` | `elevate()` — re-exec `process.execPath <resolved entry> <args>` under `sudo` | bash `[ "$EUID" -eq 0 ] \|\| exec sudo "$0" "$@"` |
| `core/runtime/cli.ts` | `Io` (incl. `tty` = bash `[ -t 1 ]`, `in` = bash stdin for `read`), `stdio`, `Main`, `ConfirmResult`, `confirm` (`read -r -p` + `^[yY]([eE][sS])?$`; three outcomes — `yes`/`no`/`eof`, the last reproducing the bash read failure under `set -e`), `confirmPartial` (same read+regex for scripts WITHOUT `set -e` — `del-user.sh:12-13`'s form: EOF keeps partial input, empty prints `cancelled`, bare `y` proceeds; only `server/deploy.ts`'s apply prompt uses it — `del-user` switched to `confirm` at split step 2), `isMainModule`, `runEntry` — the entry-point preamble every command copies; `runMain` — the error → exit-code mapping (`NxdError`/other → stderr + 1, `ExecError` → child code) | entry-point pattern (ts-core migration); `allow-domain.sh:14-15`, `del-account.sh:17-18`, `del-user.sh:12-13`; core/commands split decision |
| `core/runtime/errors.ts` | `NxdError` + `NxdErrorKind` — the typed error core functions throw on failure (`conflict`/`failed`/`invalid`/`limit`/`not-found`/`usage`); `errText` — `err instanceof Error ? err.message : String(err)` | core/commands split decision (step 0); workarounds report #13, 4th bullet |
| `core/runtime/fsx.ts` | `isFile`/`isReadableFile`/`readIfExists` — bash `[ -f ]`, `[ -r ]`, tolerant reads; S3: `atomicWrite` (mktemp+chmod+mv), `rmForce` (`rm -f`, reports the failure reason); S5: `atomicRewrite` (sed `-i` parity — temp file + chown/chmod of the original + rename, keeps owner/mode) | `show-accounts.sh` `-f` check etc.; `public-stats.sh:23-26`, `update-check.sh:19-21`, `trim-caddy-log.sh:11`; `set-stats.sh:13,15`, `set-quota.sh:20`, `add-account.sh:29-30` |
| `core/runtime/signals.ts` | `trapSignals` — bash `trap … EXIT` parity for SIGINT/SIGTERM/SIGHUP: cleanup runs once (may be async), then exit 128+signo; a second signal mid-cleanup exits immediately; cleanup failure does not mask the signal exit. Callers `unhook()` in `finally` before their own cleanup | `backup-infra.sh:6`, `backup-disk.sh:6`, `restore-test.sh:21` `trap … EXIT` |
| `core/pure/validate.ts` | `validName`, `validDomain`, `validUserId`, `validRateLimitTarget`, `validAccountId`, `validUserName`, `validQps`, `bashTestInt`, `parseDebugMinutes`, `parseOwnDomain`, `parseEcsAddress` | `resolve-user.inc`, `add-profile.sh`, `add-account.sh`, `add-user.sh`, `rate-limit.sh`, `set-quota.sh`, `debug-user.sh`, `own-domains.inc`, `who-ecs.sh` (each function cites its line) |
| `core/pure/model.ts` | types `Account`, `User`, `Profile`, `Limit`; ECS numbering: `ecsParts`, `ecsUserNumber`, `ecsXYOfUserNumber`, `nextUserEcsXY`, `nextProfileOctet` (`ECS_USER_BASE` = 200, caps `ECS_MAX_USERS` = 33·254 = 8382, `ECS_MAX_PROFILES` = 254) | `add-account.sh`, `add-profile.sh`, `add-user.sh`, `rate-limit.sh`, `set-stats.sh` |
| `core/pure/format.ts` | `fmt` (thousands), `kfmt`, `fmtF` (printf `%.*f`), `pl`, `ago`, `padLeft`, `padRight`; S2 additions: `localYmd`/`localHm`/`localYmdHms`, `daysAgoYmd` (GNU `date -d "N days ago"` = now − N·86400 s), `compareVersion` (`sort -V` approximation), `cmpStr` (C-locale `sort`), `readFields` (bash `read` splitting); S3 additions: `isoLocal` (`date -Is`), `awkG6` (awk `%.6g`); split step 1: `awkNum` (awk `+0` numeric coercion, shared by stats/ratelimit readers), `qpsText` (the `none`/`N qps` limit rendering); split step 2: `addedProfileLines` (the add-profile output block), `updatedProfileLines` (the two-line re-render block), `limitLine` (`limit for <u>: N qps per profile`) | `check-details.sh`, `usage.sh`, `check-all.sh`, `check-since.inc`, `stats.inc`, `reset-logs.sh`, `file-check.sh`, `public-stats.sh` (each function cites its line) |
| `core/dnsdist/dnsdist.ts` | `restartDnsdist` — `systemctl restart dnsdist`; `checkDnsdistConfig` — `sudo -u _dnsdist dnsdist --check-config -C dnsdistConf`; `checkDnsdistConfigRoot` — the same check BARE as root for the lifecycle commands (`add-profile.sh:63`, `del-profile.sh:23`, `rotate-doh-path.sh:18`, `rotate-dot-name.sh:19`) | `sync-dnsdist-cert.sh:12`, `rate-limit.sh:52,57`, S7 lifecycle `.sh` files |
| `core/dnsdist/limits.ts` | `parseLimitsLua`, `limitValue` (absent/empty = "no limit"); S5: `renderLimitsLua` (sorted `key = v,` / `["@k"] = v,` writer), `applyLimit` (existence check → .bak → `atomicRewrite` on an existing file / mktemp+install 640 root:_dnsdist on create → check-config/restore → `_ip` restart; throws `NxdError`, shared by rate-limit, add-user, del-user and add-account) | `rate-limit.sh:19-21` sed readers; `rate-limit.sh:32-57`, `add-account.sh:32` |
| `core/dnsdist/debug.ts` | `parseDebugLua` → `Map<user, expiryEpoch>`; S5: `debugEntries` (ordered `[user, epochText]` pairs, duplicates kept), `renderDebugLua` | `debug-user.sh`/`debug-log.sh` debug.lua format; `debug-user.sh:28-35` |
| `core/dnsdist/safesearch.ts` | `SAFE_TARGETS`, `resolveSafeSearchIps` (dig A/AAAA via local unbound, IP filter + `sort -u`), `renderSafeSearchLua` | `safesearch-update.sh:7-22` |
| `core/dnsdist/ratelimit.ts` | `readRatelimit` — `/run/dnsdist/ratelimit.stats` key=value parsing + totals | `ratelimit.inc` read side (`usage.sh`) |
| `core/dnsdist/stats.ts` | `statsDayFiles`, `statsSum` — daily `/var/lib/nxd-stats/*.stats` aggregation; S3: `isStatsDayName`/`isStatsGlobName` (name matchers), `statsAllTime` (`cat` glob + single awk stream), `trimStats` (90-day retention); S5: `statsDrop` (drop a user's rows from past days' files, today untouched) | `stats.inc` read side (`usage.sh`); `public-stats.sh:12,21`, `trim-stats.sh:7-14`; `stats.inc:20-27` (`set-stats.sh:17`) |
| `core/pihole/db.ts` | `piholeQuery` (`pihole-FTL sqlite3 …` argv per caller), `piholeExec` (same argv minus the sql argument — the statement goes to stdin, the `own_db <<SQL` heredoc form), `clientGroups` | `own-domains.inc:18`, `own-domains.inc:103-176` (S6 write side), `show-user.sh:19`, `show-profile.sh:19`, `who-ecs.sh:15` |
| `core/pihole/own-domains.ts` | typed since split step 3: `resolveOwnTarget` (`own_args` — takes `OwnTargetSpec`, throws `NxdError`), `requireOwnDomain` (`own_parse`), `listOwnDomains` (`own_list` + `own_show_name` display transform); write side: `ownIps`, `addOwnDomain` (`own_add` + the caller's `reloadLists`, rule cap `NxdError('limit')`), `deleteOwnDomain` (`own_del` + conditional `reloadLists`, `false` = no rule), `ownHasGroups`, `ownDrop`, `ownLinkProfile` | `own-domains.inc:24-51,53-61,64,66-176,141-144` |
| `core/pihole/api.ts` | `piApi` — Pi-hole REST client on `fetch` (v6 API `127.0.0.1:8080`): lazy `/auth` session from `context.piholeApiPass` (password only in the request body), `/groups` lookup, DELETE+POST `/clients`, S8: `search` (`GET /api/search/<domain>?partial=false` for `why`), `/auth` logout on `close`; `PiFetch` injectable for tests | `pihole-client.sh` (S6), `why.sh:38` (S8) |
| `core/pihole/reload.ts` | `reloadLists` — `pihole reloadlists` with stdout discarded | `own-domains.inc` callers, `sync-pihole-clients.sh:18` |
| `core/accounts/accounts.ts` | `AccountFields`, `accountIds`, `findAccount`; S5: `setQuotaLimits` (rewrite one account row's quotas), `appendAccountRow` (`$d` + printf row); split step 1: `listAccounts`/`getAccount` (+`AccountSummary`/`AccountDetails`) — the `show-accounts`/`show-account` data, typed | `accounts.lua` readers; `set-quota.sh:20`, `add-account.sh:29-30`; `show-accounts.sh`, `show-account.sh` |
| `core/users/users.ts` | `luaField`, `luaFields` (all `key="…"` values, `grep -oP` parity), `parseUsersLua`, `acctLines`, `accountRowStats`, `accountUsers` (the `user="…"` sort -u of an account's rows), `userProfilePairs`, `resolveUser`, `requireUser` (resolve + `user="…"` line check, `NxdError`); S5: `setStatsFlag` (strip/re-add `stats=false` on a user's rows); S7: `profileRowNeedle`, `firstProfileRowLine`, `deleteProfileRows`, `replaceProfileField`, `insertProfileRow` (the `ROWRE` grep/sed row surgery of the lifecycle commands); S8: `dohTokens`, `firstDohPath` (the `/dns-hex` token greps of the check/live commands); split step 1: `listUsers`/`getUser` (+`ListedRow`/`UserDetails`) — the `show-users`/`show-user` data, typed | `users.lua` grep/sed readers, `resolve-user.inc`, `update-all-profiles.sh:4-5`, `set-stats.sh:13,15`, `set-quota.sh:16-17`, `del-account.sh:11-16`, `del-profile.sh:14-22`, `rotate-*.sh`, `add-profile.sh:19,61`, `check-extra.inc:1`, `check-doh-path.sh:3` (S8); `show-users.sh`, `show-user.sh` |
| `core/profiles/profiles.ts` | `getProfile` (+`ProfileInstall`) — one profile's install-view data: row fields, `DOMAIN`, Pi-hole group (strict `clientGroups`); `NxdError` on invalid/not-found | `show-profile.sh`; core/commands split step 1 |
| `core/users/ecs.ts` | `EcsOwner`, `findEcsOwners` — typed ECS-address owner lookup for `who-ecs` (step-0 template for the API shape: data out, `NxdError` on failure) | `who-ecs.sh:6-16`; core/commands split decision |
| `core/profiles/mobileconfig.ts` | `profileId`, `profileTitle`, `renderMobileconfig`, `profileUuids`, `updateProfile` — iOS `.mobileconfig` render + `openssl smime` sign + `install` + uuid state; split step 2: `updateProfile` is typed now — returns `{enddate}` (via `certEnddate` in `core/checks/probes.ts`), throws `NxdError`/`ExecError`, prints nothing | `update-profile.sh:26-83` |
| `core/profiles/lifecycle.ts` | `addProfile` (+`AddedProfile`), `deleteProfile`, `rotateDohPath`, `rotateDotName`, `rotateDownloadPath` — the typed profile write side for commands and API callers: users.lua row surgery + the ERR-trap restore + dnsdist check + mobileconfig re-render; random hexes via `randomBytes`, external deps through `ctx` hooks (`piFetch`, `dohProbe`, `sleep`, `runner`) | `add-profile.sh`, `del-profile.sh`, `rotate-*.sh`; core/commands split step 2 |
| `core/accounts/lifecycle.ts` | `addAccount` (+`AddAccountResult` — `opts.onCreated` prints `account created:` before the limit write), `setAccountQuota`, `deleteAccount` — the typed account write side | `add-account.sh`, `set-quota.sh`, `del-account.sh`; core/commands split step 4 |
| `core/users/lifecycle.ts` | `addUser` (+`AddUserResult`), `deleteUser` (+`DeleteUserResult` — carries `stopped` on a mid-loop profile failure), `setUserStats` — the typed user write side; calls `core/profiles/lifecycle.ts` per profile | `add-user.sh`, `del-user.sh`, `set-stats.sh`; core/commands split step 2 |
| `core/dnsdist/usage.ts` | `getUsage` (+`UsageData`/`UsageAccount`/`UsageRow`) — the `usage` report's data: per-account sums + per-key rows, `_all` total, refusal counters, `firstDay` + `windowStart` (one clock read for both); `NxdError('invalid')` on bad days (decimal now, no bash octal) | `usage.sh`; core/commands split step 1 |
| `core/pihole/clients.ts` | `syncClients` (+`SyncedClient`/`SyncClientsOpts`) — the `sync-pihole-clients` logic, typed since split step 3: per-row `addClient` + `ownLinkProfile` via `ctx.piFetch`, `onNamed`/`onError` hooks instead of io, `NxdError('failed')` `N of M clients failed` when rows fail (hidden error #7), `reloadLists` last | `sync-pihole-clients.sh` (S6); the deleted `core/pihole/{allow-domain,deny-domain,del-domain,show-domains,sync-pihole-clients}.ts` modules it replaces with `own-domains.ts` |
| `core/system/` command modules | `backup-disk.ts`→`backupDisk` (spawns `backup-infra` via `ctx.binDir`), `backup-infra.ts`→`backupInfra` (+`infraList`, `collectState`), `build-public-page.ts`→`buildPublicPage`, `commands.ts`→`commands` (+`LIST`), `live.ts`→`live`, `ovh-dyn.ts`→`ovhDyn` (+`updateDynHost`, `DynFetch`), `public-page.ts`→`publicPage`, `public-stats.ts`→`publicStats`, `restore-test.ts`→`restoreTest` (+`checkTree`), `safesearch-update.ts`→`safesearchUpdate`, `sync-dnsdist-cert.ts`→`syncDnsdistCert`, `update-caddy.ts`→`updateCaddy`, `update-check.ts`→`updateCheck` (+`checkUpdates`, `UpdateFetch`) | `dns/scripts/system/*.ts` command bodies (S13b) |
| `core/checks/` command modules | `check-all.ts`→`checkAll` (+`CheckAllDeps`), `check-details.ts`→`checkDetails`, `check-ports.ts`→`checkPorts`, `debug-log.ts`→`debugLog`, `debug-user.ts`→`debugUser`, `reset-logs.ts`→`resetLogs`, `why.ts`→`why` (+`WhyDeps`) | `dns/scripts/check/*.ts` command bodies (S13c) |
| `core/checks/since.ts` | `checkSince` — check-window start from `/etc/check-reset` | `check-since.inc` |
| `core/checks/files.ts` | `snapshot` (find\|xargs\|sha256sum\|awk + find `-printf` pipelines), `diffSnapshots` (awk `-F'\t'` compare), `fileCheck` (accept/check/report cycle) | `file-check.sh:9-42` |
| `core/checks/probes.ts` | S8: `dohProbe`/`dotProbe` (node:https/node:tls, injectable), `dnsProbes`, `certEnddate`/`enddateSec`, `updatesStatus`, `mtimeSec`, `profileAgeDays`, `dotOpen`, `caddyLogSince`, `listeningPorts` | `check-extra.inc` (S8), `check-details.sh:11` |
| `core/checks/machine.ts` | S8: `ownPidChain`, /proc meminfo/loadavg/psi/uptime/cpuidle/throttle readers + `smartctl`/`sensors`/`df`/`free`/`top`/`ps`/`du` collectors and parsers | `check-extra2.inc`, `check-all.sh`/`check-details.sh` machine rows (S8) |
| `core/checks/gravity.ts` | S8: `gravityStatus` — `GRVT\|GRVN` → `Nh ago · X.XM domains` + `late` | `gravity.inc` (S8) |
| `core/checks/iptag.ts` | S8: `makeIpTagger` — cached home/PTR/operator tag per IP | `ip-tag.sh`, `check-details.sh:22-38` (S8) |
| `core/checks/ports.ts` | S8: `droppedPorts` — the journalctl + 5-grep UFW pipeline, last-grep exit in `code` | `check-ports.sh:3-7` (S8) |
| `core/checks/status.ts` | S8: `backupStatus`, `manualBackupStatus` — `/var/lib/admin-audit/{backup,manual-backup}.status` `KEY=` readers | `check-all.sh:85-112`, `check-details.sh:94-107` (S8) |

## `core/runtime/exec.ts` contract ("exec.ts API")

- `run(argv, opts) → Promise<RunResult>`; `pipe(stages, opts) → Promise<PipeResult>` (N stages, `stage[i].stdout → stage[i+1].stdin`); `stream(argv, opts) → StreamHandle` (sync, `onLine`, `killOnExit` default true).
- argv arrays only; `argv[0]` whose lowercased basename ∈ {sh, bash, dash, zsh, ksh, fish, ash, csh, tcsh} is rejected outright, whatever the args — covers `-c`, script operands, stdin-fed shells (`bash`, `bash -s`), case variants (`BASH`) and option tricks. `allowShell: true` on run/pipe/stream opts is the explicit escape hatch — no current caller needs it (deploy.ts's `bash -n` loop was removed at S12); a pre-TS `deploy.sh` rollback execs the script directly and needs none. Launcher-wrapped forms (`env bash`, `sudo bash`) are not unwrapped — the convention ban plus review covers them.
- Secrets reach a child only via `input` (stdin, then EOF) or a fetch body — never argv or env. Config values are never written into `process.env`; `env` opts merge ephemerally per call.
- Defaults: `stdin 'ignore'`, `stdout 'capture'`, `stderr 'inherit'`, `timeoutMs 0` (no wrapper timeout; tools keep their own argv timeouts). Captured output has no hidden cap; `maxBufferBytes` kills loudly, never truncates.
- Failure: non-zero exit or signal rejects `ExecError` (lowercase message, `timedOut`, `stage` for pipe). `allowFail` mirrors `|| true` — covers exit codes/signals only; spawn errors, timeouts and output-limit kills always reject. In `pipe`, operational failures on any stage reject; exit-status failures follow bash pipefail rules (last stage only, or rightmost with `pipefail`). Full contract: the `core/runtime/exec.ts` row above (origin: ts-core migration).
- `execCode(err)` maps an `ExecError` to the exit status bash's `$?` would report: `err.code`, else `1` with no signal, else `128 + signo`.

## Tests

`tests/` at repo root (not deployed): `node --test tests/` discovers `tests/**/*.test.ts` (the `tests/` arg is needed — `restore-test.ts` in `commands/system/` matches node's default `*-test.ts` glob); `tests/core/pure/*` cite the bash line behind each expectation; `tests/core/runtime/exec.test.ts` injects a fake `Runner` (no real programs spawned); `tests/commands/delegation.test.ts` asserts each remaining `users/`, `system/` and `checks/` wrapper's `main` IS the core function (8+13+7 after step 2); the converted commands get `runMain`-level tests under `tests/commands/<topic>/`. Local check commands: `docs/ki/conventions.md` → Local checks.

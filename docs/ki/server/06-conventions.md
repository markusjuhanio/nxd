---
id: KI-SERVER-06
domain: server
category: conventions
tags: [typescript, scripts, validation, deploy, manifest]
related_files:
  - server/manifest
  - server/links
  - commands/system/commands.ts
  - core/system/command-list.ts
  - commands/api/api-ctl.ts
  - commands/system/cdb-fixture.ts
  - commands/system/collect-evidence.mts
  - commands/system/restore-test.ts
  - commands/system/wg-psk.ts
  - core/system/wireguard.ts
  - core/system/restore.ts
  - core/runtime/cli.ts
  - core/runtime/context.ts
---

# server conventions

Extends `docs/ki/conventions.md`.

## TypeScript entry points

- Shape: `#!/usr/bin/env node` shebang + exec bit; `isMainModule(import.meta.url)` guard; `runEntry({ main, needsRoot })` — `needsRoot: true` everywhere except unprivileged commands (`commands`), the Mac-side `restore-test` and the server-side `cdb-fixture`; `main(ctx, args, io)` returns `0` on success — a command's own failure throws `NxdError` (the exit-code rule: `docs/ki/conventions.md` → Threat model); `io` captures stdout/stderr (`core/runtime/cli.ts`).
- Thin wrappers (S13): no plain `export const main = <core fn>` aliases remain — the last, `system/update-check` (shared with `check`), became a real main in the 4d-P1 command-shape pass. The entry files are the six read commands `show-users`/`show-user`/`show-profile`/`show-account`/`show-accounts`/`usage`, the eleven users/profiles write commands (real mains calling typed `core/{users,profiles}/lifecycle.ts`, `core/dnsdist/limits.ts` and `core/profiles/mobileconfig.ts` functions; prompts live in the command files, steps 1–2), the four own-domain commands `allow-domain`/`deny-domain`/`del-domain`/`show-domains` (real mains calling typed `core/users/own-domains.ts` functions — step 3, store-only since C2-1), the three account commands `add-account`/`set-quota`/`del-account` (real mains calling typed `core/accounts/lifecycle.ts` functions, step 4), the eight checks commands (real mains rendering typed `core/checks/{check,details,domain,profile}.ts`, `core/checks/{ports,since}.ts` and `core/dnsdist/debug.ts` data; arg checks, rendering and exit codes live in the command files, step 5a), the two backup/restore commands `backup`/`restore-test` (real mains rendering typed `core/system/{backups,restore}.ts` data, step 5b-1), the four public-page commands `build-public-page`/`public-page`/`public-stats`/`commands` (real mains over typed `core/system/` functions — file errors the bash run tolerated now throw, step 5b-2), `live` (real main over `core/system/events.ts` `streamLiveEvents`, whose `emit` callback carries each finished line, step 5b-3), the updater commands `ovh-dyn`/`update-caddy`/`safesearch-update` (real mains over typed `core/system/` functions) and `sync-dnsdist-cert` (over `core/dnsdist/dnsdist.ts`) and `wg-psk` (real main over `core/system/wireguard.ts` — WireGuard PSK inventory/rotate/verify/rollback, roadmap 12 stage 1) — `updateCaddy`'s `emit` callback carries each message line, `updateDynHost`'s OVH fetch goes through `ctx.dependencies.dynamicDnsFetch`, step 5b-4, `update-check` (real main over `core/system/updates.ts` — the `/var/lib/nxd-updates/status` snapshot writer shared with `check`, 4d-P1), `file-check.ts` and `trim-stats.ts` (arg-mapping wrappers, not plain aliases, around `core/checks/files.ts`/`core/dnsdist/stats.ts`), `cdb-fixture.ts` (owner-run fixture generator, roadmap 2b A1 — see Exceptions), `lists-update` (real main over `core/lists/fetch.ts` — the blocklist fetcher + the C2-1 catalog sync, roadmap 2b A3), `bundle-build` (real main over `core/store/publish.ts` — the manual CDB bundle publish, roadmap 2b A4), `api/api-ctl.ts` (root JSON action runner for the API — `check` only so far), `collect-evidence.mts` (standalone) and `server/deploy.ts` (the deploy engine, outside the command migration).
- Job-status records: the four cron-job entry points (`safesearch-update`, `lists-update`, `public-stats`, `trim-stats`) wrap their `main` body in `runJob(ctx, name, fn)` (`core/system/jobs.ts`) so each run writes `/var/lib/admin-audit/jobs/<name>` (`OK=`/`ERR=`/`MSG=`); the other cron jobs keep their own signals.
- Elevation: `runEntry` re-executes the resolved `.ts` under `sudo` via the private `rerunWithSudo` helper inside `core/runtime/cli.ts` (`process.execPath` + script path + original args) — never `sudo $0`.
- Paths and clock: all server paths come from `core/runtime/context.ts` `ServerContext` (`serverContext` in production; temp-dir fixtures + `nowMilliseconds`/`runner`/`dohProbe`/`dotQuery`/`dynamicDnsFetch`/`listFetch`/`sleep`/`updateFetch`/`listSources` hooks in tests).
- External programs: absolute paths from `core/runtime/bin.ts`, spawned only via `core/runtime/exec.ts` + `exec-pipe.ts`/`exec-stream.ts` (`run`/`pipe`/`stream`); tests inject `ctx.dependencies.runner`.
- Validation: names/accounts/qps/minutes/domains via `core/pure/validate.ts` (the ECS parse left with C2-2); no generated data file is left — `safesearch.lua` and its strict parse/render pair in `core/dnsdist/safesearch.ts` went at roadmap 4d D2, when the addresses moved into the store's `safesearch` table (conventions.md → Repo checklist).
- Output and errors: lowercase messages, correct punctuation, proper names/acronyms as written (DoH, DoT), prompts `(y/n)`; a thrown error goes through `runMain` — a `NxdError` or other value prints its message to stderr and exits 1, an `ExecError` exits the child's own code.
- Registration: command → `server/links` `/usr/local/bin/<cmd>` target `.ts` (exec bit) + the `commands` list in `core/system/command-list.ts` (golden literal in `tests/core/system/command-list.test.ts` — update both). A scheduled job's deployed path change lands in the same commit: `server/cron/nxd` lines, `server/systemd/*.service` `ExecStart`/`ExecStartPost`, `server/links` targets, and comments naming the script.
- Exceptions (no `links`/`commands` entry): `collect-evidence.mts` — deployed via the `commands/` dir entry but never run from the server, requires root (`sudo node`, refuses otherwise) since it must run a copy the server's own files can't be trusted for (see KI-SERVER-05); standalone — imports only `node:` builtins, never `core/`, spawns its tools via absolute `BIN` paths; `restore-test.ts` — decrypts a local backup copy and checks restore contents, no sudo (`needsRoot: false`), run on the Mac via `fnm exec --using=.node-version -- node <path>` (bare `gpg`/`age`/`tar` via PATH for Homebrew prefixes — the one exception to the `bin.ts` absolute-path rule), deployed copy on `mini` is inert; `cdb-fixture.ts` — the one server-side exception: owner-run on `mini` via `node /opt/nxd/commands/system/cdb-fixture.ts <dir> <variant>` (`needsRoot: false`, writes only under `/tmp` — the dir arg must resolve under the real `/tmp` via `realpathSync`, a symlink pointing elsewhere is refused), generates the CDB fixtures + `VERSION` marker for `server/dnsdist/test-cdb.conf` (roadmap 2b A1).
- Infrastructure exception: `server/deploy.ts` + its two libs `server/deploy-scan.ts`/`server/deploy-apply.ts` sit outside `commands/` — they are the deploy engine itself, deployed by their own three manifest file rows to `/opt/nxd/dns/deploy{,-scan,-apply}.ts` (the libs' rows sit before the `deploy.ts` row, so a partial copy never strands the engine — the deployed `deploy.ts` imports them relative to itself) so the `deploy` link (`server/links`) target exists in every checkout state (a link into the clone would dangle on a parked pre-S11 checkout). After fetch/checkout the deployed copy re-execs the checked-out `deploy.ts` (`server/` or `dns/` path — a pre-S11 checkout's `deploy.sh` is never run since 4d-P5).
- Owner flow: `deploy` → `file-check accept` → `check`; server-side work (tests, deploy validation) step by step.
- Bash history: every `.sh`/`.inc` under `dns/` was deleted at S12; `deploy.sh` survives only inside pre-S11 commits' checkouts, which `deploy <commit>` can no longer run (4d-P5).

---
id: KI-SERVER-06
domain: server
category: conventions
tags: [typescript, scripts, validation, deploy, manifest]
related_files:
  - server/manifest
  - server/links
  - commands/system/commands.ts
  - core/system/commands.ts
  - commands/system/data-import.ts
  - commands/system/cdb-fixture.ts
  - commands/system/collect-evidence.mts
  - commands/system/restore-test.ts
  - core/system/restore-test.ts
  - core/runtime/cli.ts
  - core/runtime/context.ts
  - core/runtime/elevate.ts
---

# server conventions

Extends `docs/ki/conventions.md`.

## TypeScript entry points

- Shape: `#!/usr/bin/env node` shebang + exec bit; `isMainModule(import.meta.url)` guard; `runEntry({ main, needsRoot })` — `needsRoot: true` everywhere except unprivileged commands (`commands`) and the Mac-side `restore-test`; `main(ctx, args, io)` returns the exit code, `io` captures stdout/stderr (`core/runtime/cli.ts`).
- Thin wrappers (S13): 1 `commands/**` command (`system/update-check`, shared with `check`) is `export const main = <core fn>` delegating to `core/<topic>/<cmd>.ts`; the core/commands split (decision 2026-11-17) converts them one per step. The non-delegating entry files are `who-ecs.ts` (real `main` calling `core/users/ecs.ts`, step 0), the six read commands `show-users`/`show-user`/`show-profile`/`show-account`/`show-accounts`/`usage`, the eleven users/profiles write commands (real mains calling typed `core/{users,profiles}/lifecycle.ts`, `core/dnsdist/limits.ts` and `core/profiles/mobileconfig.ts` functions; prompts live in the command files, steps 1–2), the five own-domain/Pi-hole commands `allow-domain`/`deny-domain`/`del-domain`/`show-domains`/`sync-pihole-clients` (real mains calling typed `core/pihole/own-domains.ts`/`core/pihole/clients.ts` functions, step 3), the three account commands `add-account`/`set-quota`/`del-account` (real mains calling typed `core/accounts/lifecycle.ts` functions, step 4), the eight checks commands (real mains rendering typed `core/checks/{check,details,why,inspect}.ts`, `core/checks/{ports,since}.ts` and `core/dnsdist/debug.ts` data; arg checks, rendering and exit codes live in the command files, step 5a), the three backup/restore commands `backup-infra`/`backup-disk`/`restore-test` (real mains rendering typed `core/system/{backup-infra,backup-disk,restore-test}.ts` data incl. the `teleporter: missing` marker/`TELEPORTER=` status line, step 5b-1), the four public-page commands `build-public-page`/`public-page`/`public-stats`/`commands` (real mains over typed `core/system/` functions — file errors the bash run tolerated now throw, step 5b-2), `live` (real main mapping the interval arg onto `core/system/live.ts` `liveEvents`, whose `emit` callback carries each finished line, step 5b-3), the four updater commands `ovh-dyn`/`update-caddy`/`sync-dnsdist-cert`/`safesearch-update` (real mains over typed `core/system/` functions — `updateCaddy`'s `emit` callback carries each message line, `updateDynHost`'s OVH fetch goes through `ctx.dynFetch`, step 5b-4), `data-import` (real main over typed `core/store/` functions — strict parsers, `node:sqlite` store, render/publish, roadmap item 2 task a), `own-domains-import` (real main over `core/pihole/own-import.ts` — the gravity.db → `own_domains` rebuild, roadmap 2b A2), `file-check.ts` and `trim-stats.ts` (arg-mapping wrappers, not plain aliases, around `core/checks/files.ts`/`core/dnsdist/stats.ts`), `cdb-fixture.ts` (owner-run fixture generator, roadmap 2b A1 — see Exceptions), `lists-import`/`lists-update` (real mains over `core/pihole/lists-import.ts`/`core/system/lists-update.ts` — the adlist → `lists` rebuild and the blocklist fetcher, roadmap 2b A3), `bundle-build`/`bundle-compare` (real mains over `core/system/bundle-build.ts`/`core/system/bundle-compare.ts` — the manual CDB bundle publish and the pre-stage-C Pi-hole-vs-bundle compare, roadmap 2b A4/compare), `collect-evidence.mts` (standalone) and `server/deploy.ts` (the deploy engine, outside the command migration).
- Elevation: `runEntry` re-executes the resolved `.ts` under `sudo` via `core/runtime/elevate.ts` (`process.execPath` + script path + original args) — never `sudo $0`.
- Paths and clock: all server paths come from `core/runtime/context.ts` `ServerContext` (`serverContext` in production; temp-dir fixtures + `nowMs`/`runner`/`piFetch`/`dohProbe`/`dynFetch`/`listFetch`/`sleep`/`updateFetch` hooks in tests).
- External programs: absolute paths from `core/runtime/bin.ts`, spawned only via `core/runtime/exec.ts` (`run`/`pipe`/`stream`); tests inject `ctx.runner`.
- Validation: names/accounts/qps/minutes/ECS/domains via `core/pure/validate.ts`; Lua data files parsed by `core/{accounts,users,dnsdist}/*` and strictly by `core/store/import.ts` — a format change lands in every reader/writer together (conventions.md → Repo checklist).
- Output and errors: lowercase messages, correct punctuation, proper names/acronyms as written (DoH, DoT, Pi-hole), prompts `(y/n)`; a thrown error goes through `runMain` — a `NxdError` or other value prints its message to stderr and exits 1, an `ExecError` exits the child's own code.
- Registration: command → `server/links` `/usr/local/bin/<cmd>` target `.ts` (exec bit) + the `commands` list in `core/system/commands.ts` (golden literal in `tests/core/system/commands.test.ts` — update both). A scheduled job's deployed path change lands in the same commit: `server/cron/nxd` lines, `server/systemd/*.service` `ExecStart`/`ExecStartPost`, `server/links` targets, and comments naming the script.
- Exceptions (no `links`/`commands` entry): `collect-evidence.mts` — deployed via the `commands/` dir entry but never run from the server, requires root (`sudo node`, refuses otherwise) since it must run a copy the server's own files can't be trusted for (see KI-SERVER-05); standalone — imports only `node:` builtins, never `core/`; `restore-test.ts` — decrypts a local backup copy and checks restore contents, no sudo (`needsRoot: false`), run on the Mac via `fnm exec --using=.node-version -- node <path>` (bare `gpg`/`age`/`tar`/`unzip` via PATH for Homebrew prefixes — the one exception to the `bin.ts` absolute-path rule), deployed copy on `mini` is inert; `cdb-fixture.ts` — the one server-side exception: owner-run on `mini` via `node /opt/nxd/commands/system/cdb-fixture.ts <dir> <variant>` (`needsRoot: false`, writes only under `/tmp`), generates the CDB fixtures + `VERSION` marker for `server/dnsdist/test-cdb.conf` (roadmap 2b A1).
- Infrastructure exception: `server/deploy.ts` sits outside `commands/` — it is the deploy engine itself, deployed by its own manifest file row to `/opt/nxd/dns/deploy.ts` so the `deploy` link (`server/links`) target exists in every checkout state (a link into the clone would dangle on a parked pre-S11 checkout). After fetch/checkout the deployed copy re-execs the checked-out `deploy.ts` (or `deploy.sh` inside pre-S11 commits).
- Owner flow: `deploy` → `file-check accept` → `check`; server-side work (Pi-hole settings, tests) step by step.
- Bash history: every `.sh`/`.inc` under `dns/` was deleted at S12; `deploy.sh` exists only inside pre-S11 commits' checkouts — the `deploy <commit>` rollback path still runs it from there. Never edit it.

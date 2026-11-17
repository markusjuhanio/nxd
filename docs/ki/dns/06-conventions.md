---
id: KI-DNS-06
domain: dns
category: conventions
tags: [typescript, scripts, validation, deploy, manifest]
related_files:
  - dns/manifest
  - dns/links
  - dns/scripts/system/commands.ts
  - core/system/commands.ts
  - dns/scripts/system/collect-evidence.mts
  - dns/scripts/system/restore-test.ts
  - core/system/restore-test.ts
  - core/runtime/cli.ts
  - core/runtime/context.ts
  - core/runtime/elevate.ts
---

# dns conventions

Extends `docs/ki/conventions.md`.

## TypeScript entry points

- Shape: `#!/usr/bin/env node` shebang + exec bit; `isMainModule(import.meta.url)` guard; `runEntry({ main, needsRoot })` — `needsRoot: true` everywhere except unprivileged commands (`commands`); `main(ctx, args, io)` returns the exit code, `io` captures stdout/stderr (`core/runtime/cli.ts`).
- Thin wrappers (S13a/S13b): the 26 `dns/scripts/users/*.ts` and 15 `dns/scripts/system/*.ts` commands are `export const main = <core fn>` delegating to `core/<topic>/<cmd>.ts`; `file-check.ts` and `trim-stats.ts` are arg-mapping wrappers (not plain aliases) around `core/checks/files.ts`/`core/dnsdist/stats.ts`, `collect-evidence.mts` is standalone, `check/` commands keep their full bodies until S13c, and `dns/deploy.ts` keeps its full body indefinitely — it is the deploy engine, outside the command migration.
- Elevation: `runEntry` re-executes the resolved `.ts` under `sudo` via `core/runtime/elevate.ts` (`process.execPath` + script path + original args) — never `sudo $0`.
- Paths and clock: all server paths come from `core/runtime/context.ts` `ServerContext` (`serverContext` in production; temp-dir fixtures + `nowMs`/`runner` hooks in tests).
- External programs: absolute paths from `core/runtime/bin.ts`, spawned only via `core/runtime/exec.ts` (`run`/`pipe`/`stream`); tests inject `ctx.runner`.
- Validation: names/accounts/qps/minutes/ECS/domains via `core/pure/validate.ts`; Lua data files parsed by `core/{accounts,users,dnsdist}/*` — a format change lands in every reader/writer together (conventions.md → Repo checklist).
- Output and errors: lowercase messages, correct punctuation, proper names/acronyms as written (DoH, DoT, Pi-hole), prompts `(y/n)`; a thrown error prints its message to stderr and exits 1.
- Registration: command → `dns/links` `/usr/local/bin/<cmd>` target `.ts` (exec bit) + the `commands` list in `core/system/commands.ts` (golden literal in `tests/core/system/commands.test.ts` — update both). A scheduled job's deployed path change lands in the same commit: `dns/cron/nxd` lines, `dns/systemd/*.service` `ExecStart`/`ExecStartPost`, `dns/links` targets, and comments naming the script.
- Exceptions (Mac-side, no `links`/`commands` entry): `collect-evidence.mts` — deployed via the `dns/scripts/` dir entry but never run from the server, requires root (`sudo node`, refuses otherwise) since it must run a copy the server's own files can't be trusted for (see KI-DNS-05); standalone — imports only `node:` builtins, never `core/`; `restore-test.ts` — decrypts a local backup copy and checks restore contents, no sudo (`needsRoot: false`), run on the Mac via `fnm exec --using=.node-version -- node <path>` (bare `gpg`/`age`/`tar`/`unzip` via PATH for Homebrew prefixes — the one exception to the `bin.ts` absolute-path rule), deployed copy on `mini` is inert.
- Infrastructure exception: `dns/deploy.ts` sits outside `dns/scripts/` — it is the deploy engine itself, deployed by its own manifest file row to `/opt/nxd/dns/deploy.ts` so the `deploy` link (`dns/links`) target exists in every checkout state (a link into the clone would dangle on a parked pre-S11 checkout). After fetch/checkout the deployed copy re-execs the checked-out `deploy.ts` (or `deploy.sh` inside pre-S11 commits).
- Owner flow: `deploy` → `file-check accept` → `check`; server-side work (Pi-hole settings, tests) step by step.
- Bash history: every `.sh`/`.inc` under `dns/` was deleted at S12; `deploy.sh` exists only inside pre-S11 commits' checkouts — the `deploy <commit>` rollback path still runs it from there. Never edit it.

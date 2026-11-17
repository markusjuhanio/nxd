---
id: KI-DNS-06
domain: dns
category: conventions
tags: [bash, typescript, scripts, validation, deploy, manifest]
related_files:
  - dns/scripts/lib/resolve-user.inc
  - dns/manifest
  - dns/links
  - dns/scripts/system/commands.sh
  - dns/scripts/system/commands.ts
  - dns/scripts/system/collect-evidence.sh
  - dns/scripts/system/collect-evidence.mts
  - dns/scripts/system/restore-test.sh
  - dns/scripts/system/restore-test.ts
  - core/runtime/cli.ts
  - core/runtime/context.ts
  - core/runtime/elevate.ts
---

# dns conventions

Extends `docs/ki/conventions.md`.

## TypeScript entry points (from S2; bash rules below stay until S12)

- Shape: `#!/usr/bin/env node` shebang + exec bit; `isMainModule(import.meta.url)` guard; `runEntry({ main, needsRoot })` — `needsRoot: true` everywhere except unprivileged commands (`commands`); `main(ctx, args, io)` returns the exit code, `io` captures stdout/stderr (`core/runtime/cli.ts`).
- Elevation: `runEntry` re-executes the resolved `.ts` under `sudo` via `core/runtime/elevate.ts` (`process.execPath` + script path + original args) — never `sudo $0`.
- Paths and clock: all server paths come from `core/runtime/context.ts` `ServerContext` (`serverContext` in production; temp-dir fixtures + `nowMs`/`runner` hooks in tests).
- External programs: absolute paths from `core/runtime/bin.ts`, spawned only via `core/runtime/exec.ts` (`run`/`pipe`/`stream`); tests inject `ctx.runner`.
- Validation: names/accounts/qps/minutes/ECS/domains via `core/pure/validate.ts`; Lua data files parsed by `core/{accounts,users,dnsdist}/*` — a format change must land in the bash `grep`/`sed` readers and the TS parser together until S12 (conventions.md → Repo checklist).
- Output and errors: same rules as bash — lowercase messages, correct punctuation, proper names/acronyms as written (DoH, DoT, Pi-hole), prompts `(y/n)`; a thrown error prints its message to stderr and exits 1.
- Registration: command → `dns/links` `/usr/local/bin/<cmd>` target `.ts` (exec bit) + the `commands` list in `dns/scripts/system/commands.ts` (the `commands.sh` heredoc stays frozen for rollback — update both until S12). `/usr/local/sbin/*.sh`/`*.inc` links keep pointing at bash while the files are deployed (e.g. `check-doh-path.sh`, `check-since.inc` — no live caller left after S8, removed with the files at S12). A scheduled job's deployed path change (`.sh`→`.ts`) lands in the same commit: `dns/cron/nxd` lines, `dns/systemd/*.service` `ExecStart`/`ExecStartPost`, `dns/links` targets, and comments naming the script (link names keep `.sh` until S12 where callers use them, e.g. `/usr/local/sbin/trim-caddy-log.sh`).

## Bash (until S12)

- Scripts: bash, `set -e`, self-elevate with `[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"`.
- Output: lowercase messages, correct punctuation; proper names/acronyms as written (DoH, DoT, Pi-hole); prompts `(y/n)`.
- Validation: user names via `resolve_user`, profile/account names via `valid_name` (`dns/scripts/lib/resolve-user.inc`).
- Registration: new files → `dns/manifest` (`repo|server|owner:group|mode|after`), commands → `dns/links` + `dns/scripts/system/commands.sh`.
- Exceptions (Mac-side, no `links`/`commands` entry): `collect-evidence.mts` — deployed via the `dns/scripts/` dir entry but never run from the server, requires root (`sudo node`, refuses otherwise) since it must run a copy the server's own files can't be trusted for (see KI-DNS-05); standalone — imports only `node:` builtins, never `core/` (the `.sh` stays deployed until S12); `restore-test.ts` — decrypts a local backup copy and checks restore contents, no sudo (`needsRoot: false`), run on the Mac via `fnm exec --using=.node-version -- node <path>` (bare `gpg`/`age`/`tar`/`unzip` via PATH for Homebrew prefixes — the one exception to the `bin.ts` absolute-path rule), deployed copy on `mini` is inert.
- Infrastructure exception: `dns/deploy.ts` sits outside `dns/scripts/` — it is the deploy engine itself, deployed by its own manifest file row to `/opt/nxd/dns/deploy.ts` so the `deploy` link (`dns/links`) target exists in every checkout state (a link into the clone would dangle on a parked pre-S11 checkout). After fetch/checkout the deployed copy re-execs the checked-out `deploy.ts` (or `deploy.sh` on pre-S11 commits, which stays deployed as the rollback engine until S12 — never edit it).
- Owner flow: `deploy` → `file-check accept` → `check`; server-side work (Pi-hole settings, tests) step by step.

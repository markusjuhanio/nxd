# Decision: where the command scripts live, and what to call `dns/`

**Decided (owner, 2026-11-16):** do not move the command files into `core/`. Move their logic into `core/` instead, so each command file becomes a short wrapper. After S12, in one step: the commands get their own top-level `commands/` folder (server path `/opt/nxd/commands/`), and `dns/` is renamed `server/` in the repo while its server path `/opt/nxd/dns/` stays for configs only. Nothing needs to change before S8.

## Question

Should the command files in `dns/scripts/**` (e.g. `add-user.ts`) move into the matching `core/<topic>/` folders, leaving `dns/` for configs only — and should `dns/` get a new name?

## Current state

Two kinds of code exist today:

- **`core/`** is a shared library. The plan says the API and the web apps will use it later (`docs/plans/ts-core.md:7`, `docs/ki/conventions.md:19`). `core/pure/` must stay free of Node imports so a browser can load it (`ts-core.md:152`).
- **`dns/scripts/{users,system,check}/*.ts`** are the commands you type on the server. The plan says each one should be a thin wrapper: start, check root, read arguments, call core, print (`ts-core.md:174`; shape in `docs/ki/dns/06-conventions.md:26`).

What the code really looks like:

- The command files are not thin yet. They hold about 4,400 lines in total (`wc -l dns/scripts/*/*.ts`); `add-profile.ts` alone has 410 lines. Example: the account quota checks for a new user are inside the command file (`dns/scripts/users/add-user.ts:68-90`), not in `core/`.
- Some commands call other commands, because the logic they need lives there: `add-user.ts` imports `add-profile.ts` and `rate-limit.ts` (`add-user.ts:20-21`), `del-user.ts` imports `del-profile.ts` (`del-user.ts:26`), `update-all-profiles.ts` imports `update-profile.ts` (`update-all-profiles.ts:14`).
- One command uses many core topics. `add-profile.ts` imports from accounts, dnsdist, pihole, profiles, pure, runtime and users (`add-profile.ts:11-38`). So "the matching folder" is not clear for most commands. Commands such as `update-caddy.ts` use only `runtime/` (`update-caddy.ts:11-18`) and have no topic folder at all.
- S7b left this on purpose: "logic inside command entry points, `dns/scripts/` folders … later steps" (`docs/work-log.md:8`).

How the server finds the commands (all of these name the current paths):

- Command names point to the files: 72 lines in `dns/links` (e.g. `dns/links:7` `add-user` → `/opt/nxd/dns/scripts/users/add-user.ts`).
- Timed jobs: `dns/cron/nxd:4-7,9`; `dns/systemd/save-admin-log.service:6-7`; `dns/systemd/backup-disk.service:6`.
- Bash files still call the commands through `/usr/local/sbin/*.sh` links until S12 (`docs/ki/dns/06-conventions.md:32`). The bash copies stay next to the TS copies so `deploy <old commit>` can roll back (`ts-core.md:259`).
- The planned API runs one root command at a fixed path: `/opt/nxd/dns/scripts/api/api-ctl.ts` in sudoers (`docs/plans/api-v1.md:31`, `:58`).

What `dns/` holds besides commands: deploy (`dns/deploy.sh`, `dns/manifest`, `dns/links`), configs for Caddy, dnsdist, unbound, Pi-hole, firewall, SSH, apt, systemd, cron, logging (`dns/manifest:7-40`), block lists, fonts and `config.env`. Most of it is server setup, not DNS. Note: `dns/system/` and `dns/scripts/system/` already exist, so the name `system` is taken twice.

Two things make a rename of `dns/` risky right now:

- The deploy command lives inside the repo copy on the server: `/usr/local/bin/deploy` → `/opt/nxd/repo/dns/deploy.sh` (`dns/links:73`). Deploy first updates the repo, then restarts itself from the fixed path `$REPO/dns/deploy.sh` (`dns/deploy.sh:22`). If the new commit has no `dns/` folder, that restart fails. It also reads `$REPO/dns/manifest` and `$REPO/dns/links` (`deploy.sh:39`, `:133`). Rolling back to an older commit would hit the same break the other way.
- The repo path and the server path are separate. The manifest maps them (`dns/manifest:2`: `dns/scripts/` → `/opt/nxd/dns/scripts/`). So the repo folder can be renamed without changing `/opt/nxd/dns/` on the server. Changing the server path as well touches much more: dnsdist reads `/opt/nxd/dns/data/*.lua` (`dns/dnsdist/dnsdist.conf:14-16,54`), Caddy reads `/opt/nxd/dns/config.env` (`dns/systemd/caddy.service.d/domain.conf:2`), all server paths in `core/runtime/context.ts:50-110`, the backup list (`dns/scripts/system/backup-infra.sh:23`) and the file-check paths (`context.ts:70`).

## Options

### 1. Keep the layout; move the logic into `core/` (later step)

Command files stay in `dns/scripts/**`. Their logic moves into `core/<topic>/` (e.g. the "add user" steps into `core/users/`), and each command becomes a short wrapper. Commands stop importing each other.

- Cost: medium. Per command: move functions, move tests from `tests/dns/scripts/entry.test.ts` to `tests/core/<topic>/`. No server paths change, so no `links`, cron, systemd or sudoers edits.
- Risk: low. Output must stay the same; the existing tests check that.
- Makes easier: the API (`api-ctl.ts`) can call `core/` directly instead of running command files. This is the part of your idea that brings the real gain: the code that does the work sits in its topic folder.

### 2. Move the command files into `core/<topic>/` (your proposal)

- Cost: high. Every command line in `dns/links`, cron, systemd and the sudoers path in the API plan changes; the file-check baseline changes; the S8–S12 tables in `ts-core.md` change. Many commands have no single matching folder (see `add-profile.ts` above), and the `system/` commands have no topic at all.
- Risk: medium. Until S12 the bash copies stay in `dns/scripts/`, so each command would live in two places during the migration. `core/` would then contain server-only programs that start with root checks and `sudo`, while it is meant to be the library that the API and the browser apps share. Anything that copies `core/` gets the commands too.
- Makes easier: one folder per topic to open. But option 1 gives the same benefit for the logic, without moving the commands.

### 3. Option 1, plus `commands/` and rename `dns/` → `server/` after S12 (chosen)

Same as option 1, plus one step after the TS deploy (S11) and the bash removal (S12): the command files move out of `dns/scripts/` into a top-level `commands/` folder, and `dns/` is renamed `server/` in the repo.

- Cost: medium-high. `commands/` must sit at `/opt/nxd/commands/` on the server, not under `/opt/nxd/dns/`: commands reach `core/` with relative paths and those must look the same in the repo and under `/opt/nxd/` (`ts-core.md:136`). So all command paths change: the 72 link targets, cron, the two systemd units, the API plan's sudoers path, and the file-check list needs `/opt/nxd/commands` (`context.ts:70`). One new manifest line (`commands/` → `/opt/nxd/commands/`); the `dns/scripts/` entry is removed. `git mv dns server` then updates every repo path that names `dns/` (manifest source column, `deploy.ts` paths, the `deploy` link, docs, KI, tests), plus three tool files: `.gitignore:5` (`dns/data/`, the rule that keeps secrets out of git), `.prettierignore:6-7` and `tsconfig.json:14` (which files the type check reads). The deploy self-restart must handle both the old and the new path for one release, so a rollback still works.
- Risk: medium. It is low only if done after S11 and S12, when the TS deploy is ready and the bash is gone; before that, `deploy.sh:22` breaks and the commands live in two places. A missed `.gitignore` line lets secret files into git; a missed `tsconfig.json` line silently stops type-checking the commands. One gap: the S11 deploy plan deletes files that left the repo inside a kept dir entry (`ts-core.md:241`); whether it removes a whole dir entry that left the manifest (`dns/scripts/` → `/opt/nxd/dns/scripts/`) is not stated — see open question 2.
- Makes easier: the repo reads by role — `core/` the shared library, `commands/` what you type on the server, `server/` configs and deploy — next to the later `api/` and `clients/`. `server/` fits the planned VPS move and test server.

## Recommendation

Option 3 (owner's choice), in this order:

1. Finish S8–S12 as planned. No layout change in between, so the bash rollback stays simple.
2. S13 (`docs/plans/ts-core.md`): move logic from the command files into `core/<topic>/`, starting with the commands that import each other (`add-user`, `del-user`, `update-all-profiles`). Before the API work (`api-v1.md` step 1), because `api-ctl` should call `core/` and not the command files.
3. S14: `git mv dns server`; commands move to `commands/` (server: `/opt/nxd/commands/`); `/opt/nxd/dns/` stays for configs only. End state on the server: `/opt/nxd/{core,commands,dns,package.json}`.

Reason: the work belongs in the topic folders, but the work is the logic, not the command files. The command files are the server's "front door" and are tied to fixed server paths; a shared `commands/` folder keeps them out of both `core/` (which must stay clean for the API and browser apps) and the configs folder. The rename is worth it, but only when deploy itself can survive it.

## Open questions for the owner

1. DECIDED (2026-11-16): added to `docs/plans/ts-core.md` as S13 (logic to `core/`) and S14 (layout + rename); also decided: the server path stays `/opt/nxd/dns/` — the machine is the DNS server.
2. What removes the leftover `/opt/nxd/dns/scripts/` folder on the server? The S11 deploy plan only deletes files inside a dir entry that still exists in the manifest (`ts-core.md:241`). Options: a new manifest action, or a one-time cleanup step in the layout step's plan.
3. Should `collect-evidence.mts` and `restore-test.ts` (Mac-side tools, `docs/ki/dns/06-conventions.md` "Exceptions") also move under `commands/`, or keep a separate place? Recommendation: keep them under `commands/` — they are still commands you type, just not server commands.

## Not verified

- That `node --check`, `tsc` and the tests pass after the moves — no move was tried.
- How a deploy run behaves when its own file disappears during `git checkout` — taken from reading `dns/deploy.sh:14-22`, not tested.
- The full list of places that name `dns/` in the repo — counted only for `dns/scripts` and `/opt/nxd/dns` (grep); a rename plan must grep again.
- Whether the S11 deploy (Q13/Q14 rules) will delete a dir entry that left the manifest — the plan text says only "a dir entry deletes files that left the repo" (`ts-core.md:241`).
- `docs/plans/ts-core.md` steps S8–S12 may change these paths again before the layout step.

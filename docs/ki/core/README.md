---
id: KI-CORE-INDEX
domain: core
category: overview
tags: [typescript, node, core, exec]
related_files:
  - core/runtime/exec.ts
  - core/runtime/node.ts
  - core/pure/validate.ts
  - core/pure/model.ts
  - core/pure/format.ts
  - package.json
  - tsconfig.json
  - .node-version
---

# Core Knowledge Index

Shared TypeScript core (`core/`, repo root) used by `commands/` scripts, the planned API (`api/`) and the web clients. Work order: `docs/plans/roadmap.md`.

## Knowledge Module Registry

> Global rules: [`../conventions.md`](../conventions.md) (applies to all domains; read first).

| KI ID | File | Core Scope |
| --- | --- | --- |
| `KI-CORE-01` | [`01-shared-core.md`](01-shared-core.md) | Runtime model (Node 26 type stripping, `node:` built-ins only), module map, `core/runtime/exec.ts` contract, tests. |

## Action Guards

Rules that forbid or limit an action, gathered here because the index is read on every task and the modules only when the task touches them. Details in the module named.

- Run time: ✗runtime deps/`node_modules` on the server — `node:` built-ins only (KI-CORE-01).
- Syntax: ✗non-erasable TypeScript (`enum`, runtime `namespace`, parameter properties, import aliases) (KI-CORE-01).
- `core/pure/`: ✗`node:` imports — must stay browser/API-safe (KI-CORE-01).
- External programs: only via `core/runtime/exec.ts` argv arrays; ✗shell `argv[0]` basenames (rejected unless `allowShell: true`) (KI-CORE-01).
- Secrets/config: ✗secrets in child argv or env (stdin or fetch body only); ✗config values into `process.env` (KI-CORE-01).
- `collect-evidence.mts`: standalone — ✗imports outside `node:` builtins, never `core/` or `server/` (KI-CORE-01; conventions.md → Repo checklist).

## Status

S0 landed the skeleton (2026-11-13): `core/pure/*`, `core/exec.ts`, `core/node.ts`, `tests/`, repo Node/TS setup. S1b (2026-11-14): `core/` + `package.json` deploy to `/opt/nxd/` via `server/manifest`, and `deploy` pre-flight checks the Node major and `node --check`s `.ts` files. S2 (2026-11-14): the 12 read-only commands run as `.ts` — added `cli`, `context`, `elevate`, `bin`, `config`, `fsx`, `stats`, `checks/{since,ratelimit}`, `data/{users,accounts,limits,debug}`, `pihole/{db,own-domains}` (read side). S3 (2026-11-14): the six cron/systemd jobs run as `.ts` — `trim-stats`, `trim-caddy-log`, `public-stats`, `update-check`, `save-admin-log`, `file-check`; added `fsx.atomicWrite`/`rmForce`, `pure/format.awkG6`/`isoLocal`, `stats` matchers + `statsAllTime`/`trimStats`, `checks/files.ts` (file-check snapshot/diff). S4a (2026-11-14): `safesearch-update` runs as `.ts` — added `core/data/safesearch.ts` (targets, IP filter, dig resolution, Lua render), `context.safesearchLua`, `bin.dig`. S4b (2026-11-15): `ovh-dyn` runs as `.ts` — added `context.{ovhDynhostEnv,ovhDynLog}`, `bin.{getent,ip,logger,ping}`, `Io.tty` (`[ -t 1 ]`). S4c (2026-11-15): `sync-dnsdist-cert` runs as `.ts` — added `core/dnsdist.ts` (`restartDnsdist`), `context.{caddyAcmeDir,dnsdistTlsDir}`, `bin.{chown,install,systemctl}`. S4d (2026-11-15): `update-profile`/`update-all-profiles` run as `.ts` — added `core/profile.ts` (mobileconfig render, uuid state, openssl smime sign + install), `context.{profileRoot,profileStateDir}`, `bin.openssl`, `data/users.userProfilePairs`. S4e (2026-11-15): `update-caddy` runs as `.ts` — added `context.{caddyOvhEnv,caddyfile}`, `bin.{cp,xcaddy}`. S5 (2026-11-15): the seven simple writers run as `.ts` — `rate-limit`, `set-quota`, `set-stats`, `debug-user`, `add-account`, `public-page`, `build-public-page`; added `pure/validate.bashTestInt` (decimal `[ ]` semantics), `data/limits.{renderLimitsLua,applyLimit}` + `dnsdist.checkDnsdistConfig`, `data/debug.{debugEntries,renderDebugLua}`, `data/users.setStatsFlag`, `data/accounts.{setQuotaLimits,appendAccountRow}`, `stats.statsDrop`, `fsx.atomicRewrite`, `context.{dnsdistConf,publicBuiltDir,publicFontsDir,publicPageTemplate}`, `bin.dnsdist`. S6 (2026-11-15): the five Pi-hole writers run as `.ts` — `allow-domain`, `deny-domain`, `del-domain`, `del-account`, `sync-pihole-clients`; added `pihole/db.piholeExec` (stdin SQL), `pihole/own-domains` write side (`ownIps`/`ownAdd`/`ownDel`/`ownHasGroups`/`ownDrop`/`ownLinkProfile`), `pihole/api.piApi` (REST client, fetch-injected), `pihole/reload.reloadLists`, `cli.{Io.in,confirm}` (bash `read -r` parity), `context.piholeApiPass`, `bin.pihole`. S7 (2026-11-16): the seven profile-lifecycle commands run as `.ts` — `add-profile`, `add-user`, `del-profile`, `del-user`, `rotate-doh-path`, `rotate-dot-name`, `rotate-download-path`; added `cli.confirmPartial` (read without `set -e`), `data/users` row-surgery helpers (`profileRowNeedle`/`firstProfileRowLine`/`deleteProfileRows`/`replaceProfileField`/`insertProfileRow`), `dnsdist.checkDnsdistConfigRoot` (bare-root check-config). S7b (2026-11-16): `core/` regrouped by component — `cli`/`context`/`elevate`/`bin`/`config`/`fsx`/`exec`/`node` → `core/runtime/`, `dnsdist.ts` → `core/dnsdist/dnsdist.ts`, `data/{limits,debug,safesearch}` + `checks/ratelimit` + `stats` → `core/dnsdist/`, `data/accounts` → `core/accounts/`, `data/users` → `core/users/`, `profile` → `core/profiles/mobileconfig.ts` (`core/data/` gone); tests mirror under `tests/core/`. S13a (2026-11-17): the 26 `dns/scripts/users/` command bodies moved verbatim into `core/<topic>/` command modules (`accounts/`, `users/`, `profiles/`, `dnsdist/`, `pihole/`); the command files are thin `main = <fn>` wrappers and the duplicated exit-code idiom became `execCode` in `runtime/exec.ts`. S13b (2026-11-17): the 15 `dns/scripts/system/` command bodies moved to `core/system/` — `file-check`/`trim-stats` stay arg-mapping wrappers (`core/checks/files.ts`, `core/dnsdist/stats.ts`), `collect-evidence.mts` stays standalone, `backup-disk` spawns `backup-infra` via `ctx.binDir`. S13c (2026-11-17): the 7 `dns/scripts/check/` command bodies moved to `core/checks/` — S13 complete; the only non-delegating entry files left are `file-check.ts`/`trim-stats.ts`, `collect-evidence.mts` and `server/deploy.ts`. S14 (2026-11-17): layout rename — `dns/` → `server/`, the 51 command entry files moved out to top-level `commands/{checks,system,users}/` (deployed `/opt/nxd/commands/`); `/opt/nxd/dns/` stays for configs and data; the deployed engine re-execs `server/deploy.ts` → `dns/deploy.ts` → `dns/deploy.sh` so rollback works across the rename. Roadmap item 2 task (a) (2026-11-19): `core/store/` — the `node:sqlite` store at `/var/lib/nxd/data.sqlite` plus the strict Lua parsers, byte-exact renderers and validate-then-atomic publish path behind the new `data-import` command; the Lua files stay the runtime format until task (b). Roadmap item 2 task (b1) (2026-11-19): `backup-infra` snapshots the store into every backup as `state/data.sqlite` (`snapshotStore` in `core/store/db.ts`, `snapshotDataDb` in `core/system/backup-infra.ts`) and `restore-test` verifies it opens with all five store tables. Roadmap item 2 task (b2-1) (2026-11-19): the `limits` writer moves to the store — `writeStore` (`core/store/publish.ts`) runs every store write as transaction → `appendDataAudit` (`core/store/audit.ts`, `/var/lib/admin-audit/data.log`) → scoped publish; `applyLimit` uses it with `setLimitRow`/`deleteLimitRow` and republishes only `limits.lua`; `data-import apply` goes through the same path.
 Roadmap item 2 task (b2-2) (2026-11-20): the `accounts` writer and all account readers move to the store — `accounts.lua` is retired (kept only as `parseAccountRows` fixture text); `add-account`/`set-quota`/`del-account` write through `writeStore` with one audit line each (`add-account` commits the shared 150 qps `@id` limit in the same transaction and republishes `limits.lua`, `del-account` clears `@acct` in the same transaction, `set-quota` publishes nothing); `readStore`/`listAccountRows`/`getAccountRow`/`insertAccountRow`/`setAccountQuotaRow`/`deleteAccountRow` in `core/store/db.ts` back the readers (`show-accounts`, `show-account`, `check` counts, `add-user`/`add-profile` quotas, `rate-limit @account`, own-domain `@account`, `del-account` pre-checks); `data-import` preserves store accounts and never reads the file.

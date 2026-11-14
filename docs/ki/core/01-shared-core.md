---
id: KI-CORE-01
domain: core
category: architecture
tags: [typescript, node, exec, validate, format]
related_files:
  - core/exec.ts
  - core/node.ts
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
- Node major pin (26) lives in `package.json` engines, `.node-version`, `core/node.ts` (`NODE_MAJOR`), `dns/apt/nodejs.list` (`node_26.x`) and docs — change together (Repo checklist).
- Entry points are thin `.ts` files under `dns/scripts/**` (`core/` later serves `api/`): shebang `#!/usr/bin/env node` (works on Mac fnm and server `/usr/bin/node`), `assertNodeMajor()` first, self-elevate, parse args, call core, print.
- Deployment (S1b): `dns/manifest` copies `core/` → `/opt/nxd/core/` and `package.json` → `/opt/nxd/package.json`; the `"type": "module"` marker must sit at `/opt/nxd/` so deployed `.ts` files resolve as ESM. `deploy` pre-flight runs `node --check` on `.ts` under `dns/`+`core/` and checks the Node major against `engines`.
- `core/pure/` has no `node:` imports — safe for the browser clients and the API.

## Modules (as of S0)

| File | Contents | Ported from |
|---|---|---|
| `core/pure/validate.ts` | `validName`, `validUserId`, `validRateLimitTarget`, `validAccountId`, `validUserName`, `validQps`, `parseDebugMinutes`, `parseOwnDomain`, `parseEcsAddress` | `resolve-user.inc`, `add-profile.sh`, `add-account.sh`, `add-user.sh`, `rate-limit.sh`, `debug-user.sh`, `own-domains.inc`, `who-ecs.sh` (each function cites its line) |
| `core/pure/model.ts` | types `Account`, `User`, `Profile`, `Limit`; ECS numbering: `ecsParts`, `ecsUserNumber`, `ecsXYOfUserNumber`, `nextUserEcsXY`, `nextProfileOctet` (cap `ECS_MAX_USERS` = 33·254 = 8382, `ECS_MAX_PROFILES` = 254) | `add-account.sh`, `add-profile.sh`, `add-user.sh`, `rate-limit.sh`, `set-stats.sh` |
| `core/pure/format.ts` | `fmt` (thousands), `kfmt`, `pl`, `ago`, `padLeft`, `padRight` | `check-details.sh`, `usage.sh`, `check-all.sh` (each function cites its line) |
| `core/exec.ts` | the only way root code starts external programs: `run`, `pipe`, `stream`, `ExecError` | contract: `docs/plans/ts-core.md` → exec.ts API |
| `core/node.ts` | `NODE_MAJOR`, `nodeMajorOk`, `assertNodeMajor` | ts-core.md → Node: install and pin |

## `core/exec.ts` contract (summary — the plan file is authoritative)

- `run(argv, opts) → Promise<RunResult>`; `pipe(stages, opts) → Promise<PipeResult>` (N stages, `stage[i].stdout → stage[i+1].stdin`); `stream(argv, opts) → StreamHandle` (sync, `onLine`, `killOnExit` default true).
- argv arrays only; `argv[0]` whose lowercased basename ∈ {sh, bash, dash, zsh, ksh, fish, ash, csh, tcsh} is rejected outright, whatever the args — covers `-c`, script operands, stdin-fed shells (`bash`, `bash -s`), case variants (`BASH`) and option tricks. `allowShell: true` on run/pipe/stream opts is the explicit escape hatch — the only known need is running a pre-TS `deploy.sh` on rollback before S11. Launcher-wrapped forms (`env bash`, `sudo bash`) are not unwrapped — the convention ban plus review covers them.
- Secrets reach a child only via `input` (stdin, then EOF) or a fetch body — never argv or env. Config values are never written into `process.env`; `env` opts merge ephemerally per call.
- Defaults: `stdin 'ignore'`, `stdout 'capture'`, `stderr 'inherit'`, `timeoutMs 0` (no wrapper timeout; tools keep their own argv timeouts). Captured output has no hidden cap; `maxBufferBytes` kills loudly, never truncates.
- Failure: non-zero exit or signal rejects `ExecError` (lowercase message, `timedOut`, `stage` for pipe). `allowFail` mirrors `|| true` — covers exit codes/signals only; spawn errors, timeouts and output-limit kills always reject. In `pipe`, operational failures on any stage reject; exit-status failures follow bash pipefail rules (last stage only, or rightmost with `pipefail`). Full contract: `docs/plans/ts-core.md` → exec.ts API.

## Tests

`tests/` at repo root (not deployed): `node --test` discovers `tests/**/*.test.ts`; `tests/core/pure/*` cite the bash line behind each expectation; `tests/core/exec.test.ts` injects a fake `Runner` (no real programs spawned). Local check commands: `docs/ki/conventions.md` → Local checks.

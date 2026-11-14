---
id: KI-CORE-INDEX
domain: core
category: overview
tags: [typescript, node, core, exec]
related_files:
  - core/exec.ts
  - core/node.ts
  - core/pure/validate.ts
  - core/pure/model.ts
  - core/pure/format.ts
  - package.json
  - tsconfig.json
  - .node-version
---

# Core Knowledge Index

Shared TypeScript core (`core/`, repo root) used by `dns/` scripts, the planned API (`api/`) and the web clients. Roadmap and per-step plans: `docs/plans/ts-core.md`.

## Knowledge Module Registry

> Global rules: [`../conventions.md`](../conventions.md) (applies to all domains; read first).

| KI ID | File | Core Scope |
| --- | --- | --- |
| `KI-CORE-01` | [`01-shared-core.md`](01-shared-core.md) | Runtime model (Node 26 type stripping, `node:` built-ins only), module map, `core/exec.ts` contract, tests. |

## Status

S0 landed the skeleton (2026-11-13): `core/pure/*`, `core/exec.ts`, `core/node.ts`, `tests/`, repo Node/TS setup. S1b (2026-11-14): `core/` + `package.json` deploy to `/opt/nxd/` via `dns/manifest`, and `deploy` pre-flight checks the Node major and `node --check`s `.ts` files. `core/data`, `context`, `config`, `bin`, `elevate`, `cli`, `fsx`, `stats`, `dnsdist`, `profile`, `iptag`, `pihole/*`, `checks/*` arrive with the migration steps that need them (ts-core.md → Migration order).

# nxd Knowledge Base (KI)

## Governance & Workflow

- System instructions & prompt rules: `~/agent-setup/AGENTS.md` (global rules, linked into Devin)
- Development workflow & protocols: `~/agent-setup/workflow.md`
- Global conventions and project facts: [`conventions.md`](conventions.md) — this folder and the rest of `docs/` are tracked in this repo; `.agents/` scratch is git-ignored
- Work state log: [`../work-log.md`](../work-log.md)
- Owner docs (Finnish, synced by `update-docs`): `docs/manual/` in the code repo — quick reference `01-manual.md`, details `02-reference.md`, `03-troubleshooting.md`, `04-incident.md`, `05-recovery.md`, `06-technologies.md` — and `docs/plans/legal-checklist.md`

## Knowledge Domains

- **Shared Core (TypeScript)** ([`docs/ki/core/`](core/README.md)):
  - Reusable TypeScript core (`core/`) for `commands/`, the API and the web clients: validation, ECS model, output formatting, the single external-program wrapper (`core/runtime/exec.ts`), Node version guard. Work order: `docs/plans/roadmap.md`.
- **Server — DNS infrastructure** ([`docs/ki/server/`](server/README.md)):
  - Layered encrypted DNS service (DoH & DoT) running on Debian with Caddy, dnsdist, Pi-hole FTL, and unbound.
  - Profile-based ad/tracker/malware filtering, EDNS Client Subnet (ECS) routing, dynamic DNS, automated TLS cert management, and hardening.
- **Backend API (Planned)** (`api/` → `docs/ki/api/`):
  - Node.js API service for user/profile management, telemetry, and integration with the DNS engine.
- **Clients (Planned)**:
  - Admin app (`clients/admin/` → `docs/ki/clients/admin/`) and user app (`clients/user/` → `docs/ki/clients/user/`) for profile configuration, stats dashboard, and self-service administration.

## Server Module Structure

Refer to the [Server Knowledge Index](server/README.md) for detailed documentation:
1. [01. Architecture & Query Lifecycle](server/01-architecture-and-flow.md)
2. [02. Profiles & Filtering Model](server/02-profiles-and-filtering.md)
3. [03. Security, Hardening & Networking](server/03-security-and-networking.md)
4. [04. Operations, Deploy & Disaster Recovery](server/04-operations-and-deploy.md)
5. [05. Monitoring, Troubleshooting & CLI Reference](server/05-monitoring-and-cli.md)

## Core Module Structure

Refer to the [Core Knowledge Index](core/README.md):
1. [01. Shared core](core/01-shared-core.md) — runtime model, module map, `core/runtime/exec.ts` contract, tests.


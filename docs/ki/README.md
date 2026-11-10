# nxd Knowledge Base (KI)

## Governance & Workflow

- System instructions & prompt rules: [`AGENTS.md`](../../AGENTS.md)
- Development workflow & protocols: [`docs/workflow.md`](../workflow.md)
- Work state log: [`docs/work-log.md`](../work-log.md)
- Owner docs (Finnish, synced by `update-docs`): folder [`docs/manual/`](../manual/): quick reference [`manual.md`](../manual/manual.md), details [`reference.md`](../manual/reference.md), [`troubleshooting.md`](../manual/troubleshooting.md), [`incident.md`](../manual/incident.md), [`recovery.md`](../manual/recovery.md), [`technologies.md`](../manual/technologies.md)

## Knowledge Domains

- **DNS Infrastructure** ([`docs/ki/dns/`](dns/README.md)):
  - Layered encrypted DNS service (DoH & DoT) running on Debian with Caddy, dnsdist, Pi-hole FTL, and unbound.
  - Profile-based ad/tracker/malware filtering, EDNS Client Subnet (ECS) routing, dynamic DNS, automated TLS cert management, and hardening.
- **Backend API (Planned)** (`api/` → `docs/ki/api/`):
  - Node.js API service for user/profile management, telemetry, and integration with the DNS engine.
- **Clients (Planned)**:
  - Admin app (`clients/admin/` → `docs/ki/clients/admin/`) and user app (`clients/user/` → `docs/ki/clients/user/`) for profile configuration, stats dashboard, and self-service administration.

## DNS Module Structure

Refer to the [DNS Knowledge Index](dns/README.md) for detailed documentation:
1. [01. Architecture & Query Lifecycle](dns/01-architecture-and-flow.md)
2. [02. Profiles & Filtering Model](dns/02-profiles-and-filtering.md)
3. [03. Security, Hardening & Networking](dns/03-security-and-networking.md)
4. [04. Operations, Deploy & Disaster Recovery](dns/04-operations-and-deploy.md)
5. [05. Monitoring, Troubleshooting & CLI Reference](dns/05-monitoring-and-cli.md)


# nxd Knowledge Base (KI)

Welcome to the project Knowledge Item (KI) repository. This repository organizes architecture, system specifications, domain logic, and operational procedures into modular knowledge items.

## Governance & Workflow

- System instructions & prompt rules: [`docs/gemini.md`](file:///Users/markusollonqvist/nxd/docs/gemini.md)
- Development workflow & protocols: [`docs/workflow.md`](file:///Users/markusollonqvist/nxd/docs/workflow.md)
- Work state log: [`docs/work-log.md`](file:///Users/markusollonqvist/nxd/docs/work-log.md)

## Knowledge Domains

- **DNS Infrastructure** ([`docs/ki/dns/`](file:///Users/markusollonqvist/nxd/docs/ki/dns/README.md)):
  - Layered encrypted DNS service (DoH & DoT) running on Debian with Caddy, dnsdist, Pi-hole FTL, and unbound.
  - Profile-based ad/tracker/malware filtering, EDNS Client Subnet (ECS) routing, dynamic DNS, automated TLS cert management, and hardening.
- **Backend API (Planned)**:
  - Node.js API service for user/profile management, telemetry, and integration with the DNS engine.
- **Web Frontend (Planned)**:
  - Client web application (Angular / React) for profile configuration, stats dashboard, and self-service administration.

## DNS Module Structure

Refer to the [DNS Knowledge Index](file:///Users/markusollonqvist/nxd/docs/ki/dns/README.md) for detailed documentation:
1. [01. Architecture & Query Lifecycle](file:///Users/markusollonqvist/nxd/docs/ki/dns/01-architecture-and-flow.md)
2. [02. Profiles & Filtering Model](file:///Users/markusollonqvist/nxd/docs/ki/dns/02-profiles-and-filtering.md)
3. [03. Security, Hardening & Networking](file:///Users/markusollonqvist/nxd/docs/ki/dns/03-security-and-networking.md)
4. [04. Operations, Deploy & Disaster Recovery](file:///Users/markusollonqvist/nxd/docs/ki/dns/04-operations-and-deploy.md)
5. [05. Monitoring, Troubleshooting & CLI Reference](file:///Users/markusollonqvist/nxd/docs/ki/dns/05-monitoring-and-cli.md)


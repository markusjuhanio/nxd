# nxd

A self-hosted encrypted DNS service for multiple users and devices, running on a Debian home server. It supports DNS-over-HTTPS (DoH) and DNS-over-TLS (DoT) with per-profile filtering for ads, trackers, and malware. Written in TypeScript on Node.js 26.

## Overview

nxd serves DNS for a household today and is built to grow into a multi-customer service. Each device gets encrypted DNS with its own credentials, each user gets filter profiles, and each account gets usage quotas and rate limits.

- **Encrypted DNS everywhere** — each profile has one secret domain name used for both DoH (`https://<name>/dns-query` in browsers and iOS `.mobileconfig` profiles) and DoT (`<name>` in Android Private DNS). Plain DNS works on local network (LAN) and VPN addresses. All DoH traffic uses standard HTTPS port 443 through Caddy.
- **Profile-based filtering** — built-in `default`, `ads`, `threat`, and `kids` profiles cover 8 blocklist categories from 12 remote feeds and 3 local lists (HaGeZi, OISD, CTI, and local Finnish lists).
- **Custom domain rules** — allow or block specific domains per account, user, or profile. Allow rules take priority over block rules.
- **Kids profile** — forces SafeSearch on Google, Bing, DuckDuckGo, and YouTube, blocks adult, gambling, piracy, and other encrypted DNS providers, and blocks iCloud Private Relay.
- **Privacy by design** — no individual DNS queries are logged. Only daily query counts per profile are stored, and the public status page shows service totals only.
- **Command-line management** — CLI commands for managing users and profiles, rotating credentials, checking usage and health, running backups, and live debugging.

## History

- The DNS service started as a simple Pi-hole setup on a home network and ran there for a few years.
- In fall 2026, it was expanded for use outside the home: first with a Tailscale VPN, then with DoH and DoT access through Caddy, dnsdist, Pi-hole, and unbound.
- The automation started as bash scripts (written with Claude), moved to TypeScript (with Devin), and is now developed with Antigravity. Core infrastructure is AI-assisted; the API is written more by hand, and the planned web clients will be too.
- Pi-hole was replaced to support growth. Its rules live in a single database (`gravity.db`) that every server would have to copy and keep in sync, and its client-mapping limits the number of users. Now the management server builds versioned, read-only lookup files (CDB) that any number of DNS servers can load directly.

## Architecture

```
Internet ── DoH :443 (*.dns /dns-query) ──> Caddy ──(HTTP/2)──> dnsdist :8053 ─┐
         ── DoT :853 (TLS SNI)          ──> Caddy ──(TCP)─────> dnsdist :8853 ─┤
         ── Web :443                    ──> Caddy (status page, profiles)      │
LAN :53 / VPN :53 ────────────────────────────────────────────> dnsdist :53 ───┤
                                                                               │ decides:
                    users.cdb:     profile credentials & rules                 │ own allow →
                    blocklist.cdb: blocked domains & categories                │ own block →
                    config.cdb:    SafeSearch, rate limits, debug              │ blocklists →
                                                                               ▼
                                                                  unbound :5335 → root DNS
```

dnsdist handles all DNS traffic directly using a versioned bundle of read-only lookup files (**CDB**, constant database) built by nxd:

- `blocklist.cdb` — maps domain names to blocklist categories.
- `users.cdb` — maps each profile's secret name to its settings, quotas, and custom domain rules.
- `config.cdb` — stores SafeSearch targets, rate limits, and debug settings.

Because dnsdist reads these CDB files directly in memory, there is no database server in the DNS query path.

Accounts, users, profiles, and settings are stored in a root-only SQLite database. Every change runs in a single transaction, writes an audit log entry, and rebuilds the CDB bundle. dnsdist detects the new version and reloads it without dropping queries.

## Tech stack

| Layer          | Choice                                                                                                             |
| -------------- | ------------------------------------------------------------------------------------------------------------------ |
| Runtime        | Node.js 26 (runs TypeScript directly; `core/`, `commands/`, and `server/` use built-ins only; `api/` uses Fastify) |
| Data store     | SQLite (`node:sqlite`) with transactional writes and an audit log                                                  |
| DNS server     | dnsdist — handles DoH, DoT, and plain LAN/VPN DNS, rate limits, SafeSearch, and CDB lookups                        |
| Resolver       | unbound — local recursive DNS resolver with DNSSEC validation                                                      |
| Web & TLS edge | Caddy — handles HTTPS certificates (ACME), HTTP/3, status page, profile downloads, and DoH/DoT proxying            |
| Lookup format  | CDB (constant database) — fast read-only key-value files, implemented in TypeScript                                |
| OS & security  | Debian 13, ufw firewall rate limits, unprivileged service users, and systemd sandboxing                            |
| Backups        | Encrypted `tar` + `age` archives on a USB drive, verified with an automated restore test                           |
| Deploy         | Git-based deploy script that syncs tracked server files and supports rollback to any commit                        |

## Engineering highlights

- **Locked-down surface** — each profile uses one secret domain name as its credential. Caddy drops unknown web paths, dnsdist refuses unknown credentials, and firewall rules restrict outbound network access for services.
- **Automated checks** — automated tests (`node --test`), strict TypeScript checking (`tsc --noEmit`), ESLint, and Prettier.
- **Visibility without query logs** — health checks (`check`, `details`), per-profile daily counters (`usage`), live traffic view (`live`), block-reason lookup (`why`), live profile inspection (`inspect`), and deployed-file drift checks (`file-check`).
- **Safe updates** — new CDB bundles are staged and verified before switching live (keeping the last 3 versions), and server deploys can roll back to any git commit.
- **Documented decisions** — architecture decisions live in `docs/plans/decisions/`, and upcoming work is tracked in `docs/plans/roadmap.md`.

## Repository layout

| Path        | Contents                                                                                                 |
| ----------- | -------------------------------------------------------------------------------------------------------- |
| `api/`      | Self-service Fastify API (routes, schemas, auth, handlers)                                               |
| `core/`     | Shared TypeScript logic (database store, CDB, blocklists, profiles, health checks)                       |
| `commands/` | CLI commands for users, checks, and system management                                                    |
| `server/`   | Server config files (Caddy, dnsdist, unbound, ufw, systemd, cron) and the deploy script                  |
| `tests/`    | Automated tests for core, commands, API, and server                                                      |
| `docs/`     | Technical specs (`ki/`), Finnish owner manuals (`manual/`), plans and decisions (`plans/`), and work log |

## Development

Requires Node.js 26 (`.node-version`; managed with [fnm](https://github.com/Schniz/fnm)):

```sh
npm ci
npm run check    # typecheck + lint + format check + tests
```

Local checks run on your dev machine. Deploying to the server is a separate step run on the server: `deploy [status|dry-run|<commit>]`.

## Status & roadmap

Running in production at home. The self-service API (`api/`) is in progress. Next on the roadmap: web apps for customers and admins, followed by additional VPS nodes pulling CDB bundles over WireGuard for a multi-tenant service.

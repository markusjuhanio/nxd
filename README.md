# nxd

Encrypted DNS server (DoH and DoT) for multiple users and devices, running on Debian 13 and written in TypeScript on Node.js 26.

It currently runs for a household, with multi-tenant support in progress. Each account has usage quotas and rate limits, each user has filter profiles, and each profile gets a secret domain name used as its credential for DoH (`https://<name>/dns-query`, iOS `.mobileconfig`) and DoT (`<name>`, Android Private DNS), plus plain DNS on LAN and VPN.

Built-in profiles (`default`, `ads`, `threat`, `kids`) filter across 8 categories using 12 remote feeds (HaGeZi, OISD, CTI) and 3 local Finnish lists. Accounts, users, and profiles can also set custom allow and block rules (allow beats block). The `kids` profile enforces SafeSearch (Google, Bing, DuckDuckGo, YouTube) and blocks adult, gambling, piracy, DoH/VPN/proxy bypasses, and iCloud Private Relay.

No full per-query logs are kept: only daily query counts per profile, and the public status page shows service totals only.

<p align="center">
  <img src="./docs/images/public-page-light.png" width="720" alt="nxd public page">
</p>

## Architecture

```
Internet ── DoH :443 (*.dns /dns-query) ──> Caddy ──(HTTP/2)──> dnsdist :8053 ─┐
         ── DoT :853 (TLS SNI)          ──> Caddy ──(TCP)─────> dnsdist :8853 ─┤
         ── Web :443                    ──> Caddy (status page, profiles)      │
LAN :53 / VPN :53 ────────────────────────────────────────────> dnsdist :53 ───┤
                                                                               │ decides:
                    users.cdb:     profile credentials, quotas & rules         │ own allow →
                    blocklist.cdb: blocked domains & categories                │ own block →
                    config.cdb:    SafeSearch, rate limits, debug              │ blocklists →
                                                                               ▼
                                                                  unbound :5335 → root DNS
```

`dnsdist` handles all DNS traffic in memory using a versioned bundle of read-only CDB (constant database) files implemented in TypeScript, so there is no database in the query path. Account and profile changes run in a single SQLite transaction, append to an audit log, and stage, verify, and publish a new CDB bundle (keeping the last 3 versions). `dnsdist` reloads the new bundle without dropping queries.

## Stack

- Node.js 26 (native TypeScript; `core/`, `commands/`, and `server/` use built-ins only; `api/` uses Fastify)
- Root-only SQLite (`node:sqlite`) and read-only CDB lookup files
- Caddy (ACME, HTTP/3, status page, profile downloads, DoH/DoT proxy; drops unknown web paths)
- dnsdist (refuses unknown credentials) and unbound (recursive + DNSSEC)
- Debian 13, ufw rate limits and outbound egress blocks, unprivileged service users, systemd sandboxing
- Encrypted `tar` + `age` USB backups with automated restore tests, git-based `deploy` script with rollback

## History

Started as a home Pi-hole setup, then expanded in fall 2026 with Tailscale, Caddy, dnsdist, Pi-hole, and unbound. Pi-hole was replaced because syncing `gravity.db` across servers didn't scale and its client-mapping limited user counts. Building versioned CDB files lets any number of DNS nodes load rules directly.

Automation evolved from bash scripts (Claude) to TypeScript (Devin) and is now maintained with Antigravity; the API and planned web clients are written more by hand.

## Repository layout

- `api/`: Self-service Fastify API
- `core/`: Shared logic (SQLite store, CDB builder, blocklists, profiles, health checks)
- `commands/`: CLI for user management, credential rotation, `usage`, `live`, `why`, `inspect`, `check`, `details`, `file-check`, and backups
- `server/`: Caddy, dnsdist, unbound, ufw, systemd, cron configs and `deploy` script
- `tests/`: Automated tests (`node --test`)
- `docs/`: Technical specs (`ki/`), Finnish owner manuals (`manual/`), decisions (`plans/decisions/`), `plans/roadmap.md`, and work log

## Development

Requires Node.js 26 (`.node-version`, e.g. via `fnm`):

```sh
npm ci
npm run check    # tsc --noEmit + eslint + prettier + node --test
```

Server deployment is run on the server: `deploy [status|dry-run|<commit>]`.

## Status

Running in production at home. The self-service API (`api/`) is in progress; next up are web apps for customers and admins, and additional VPS nodes pulling CDB bundles over WireGuard.

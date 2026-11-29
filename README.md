# nxd

A self-hosted, multi-tenant encrypted DNS service — DNS-over-HTTPS and DNS-over-TLS with per-profile ad/tracker/malware filtering — running in production on a Debian home server. Written in TypeScript on Node.js 26.

## Overview

nxd serves DNS to a household today and is designed as the foundation of a commercial DNS service: every device gets encrypted DNS with its own credentials, every user gets filter profiles, and every account gets quotas and rate limits.

- **Encrypted DNS everywhere** — one secret name per profile is the credential for both DoH (`https://<sni>/dns-query`, iOS `.mobileconfig` profiles, browsers) and DoT (`<sni>` FQDN, Android Private DNS); plain DNS on LAN/VPN source ranges. The DoH URL is portless, so every client dials `:443` — Caddy's wildcard `/dns-query` route proxies pooled h2c to dnsdist `127.0.0.1:8053` with the client SNI in the `x-nxd-sni` header.
- **Profile-based filtering** — `default`, `ads`, `threat`, `kids` profiles over 8 blocklist categories fed by 12 remote feeds and 3 local lists (HaGeZi, OISD and CTI feeds, plus local Finnish ad/threat/kids lists); `add-user` also creates an unfiltered `none` profile.
- **Own-domain rules** — allow/deny entries at account, user and profile level, with allow-beats-deny resolution.
- **Kids profile** — SafeSearch spoofing for Google/Bing/DuckDuckGo/YouTube, adult/gambling/piracy/DoH-bypass lists, iCloud Private Relay blocking.
- **Zero-day scam scanning** — suspicious hosts go through free local prechecks before a budget-capped Devin cloud-browser scan. crt.sh certificate transparency and Traficom RSS discovery feed a private queue; candidate verdicts auto-publish expiring threat blocks (re-scanned near expiry) managed by `scan-entries`, and scan evidence stays root-only.
- **Privacy by design** — no per-query logs anywhere; daily per-profile counters are the only query data. The public stats page shows service totals only.
- **Full CLI lifecycle** — 48 documented commands for provisioning, secret rotation, usage stats, backups, health checks, scam scanning and live debugging.

## History

- The DNS service started as a plain Pi-hole install on the home network — no Caddy, dnsdist or unbound — and ran there for a few years.
- In fall 2026 it was extended for use outside the home: first a Tailscale VPN into the home LAN, then DoH/DoT access through Caddy, dnsdist, Pi-hole and unbound.
- The automation was first written in bash with Claude, then ported to TypeScript with Devin. The core infrastructure is AI-driven; the planned API and clients will be written more by hand.
- Pi-hole was removed for scalability: its rules live in `gravity.db`, a mutable database every node would have to copy and keep in sync, and its ECS client mapping caps the user count. The versioned CDB bundle replaces it — one control plane builds read-only files that any number of dnsdist nodes can serve.

## Architecture

```
Internet ── DoH :443 *.dns /dns-query ──> Caddy ──h2c+x-nxd-sni──> dnsdist :8053 ─┐
         ── DoT :853 ──> Caddy (TLS SNI)        ────TCP+PROXY v2──> dnsdist :8853 ─┤
         ── Web :443 ──> Caddy (public page, profiles, ACME, HTTP/3)    │
LAN :53 / VPN :53 ─────────────────────────────────────────────────> dnsdist :53 ──┤
                                                                       │ decides:
                    users.cdb: SNI/alias → profile record               │ own allow →
                    blocklist.cdb: name → category mask                 │ own deny →
                    config.cdb: SafeSearch, limits, debug               │ blocklists →
                                                                       ▼
                                                          unbound :5335 → root DNS
```

The hot path is reimplemented rather than assembled: dnsdist answers queries itself and decides blocking from a versioned **CDB bundle** (constant databases) that the service builds — `blocklist.cdb` (domain → category mask, DNS wire-format keys), `users.cdb` (credential → profile record with quotas and own rules) and `config.cdb` (SafeSearch targets, limits). The CDB reader/writer is implemented in TypeScript from the format spec and consumed natively by dnsdist — no database server sits in the query path.

The business data lives in a root-only SQLite store (`node:sqlite`). Every write is one transaction that also appends an audit line and republishes the bundle; dnsdist hot-reloads it atomically.

Pi-hole was the previous filter engine and has been fully migrated off and uninstalled.

## Tech stack

| Layer          | Choice                                                                                                                                                                                                                                                                                                |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Runtime        | Node.js 26 — native TypeScript type stripping, `node:` built-ins only, **zero runtime dependencies**                                                                                                                                                                                                  |
| Data store     | `node:sqlite`, single source of truth, transactional writes + audit log                                                                                                                                                                                                                               |
| DNS front      | dnsdist — DoH on loopback h2c :8053 (fed by Caddy's :443 `/dns-query` route — the profile URL is portless) and TLS termination for the DoT backend :8853, per-thread FFI Lua, native CDB lookups, rate limits, SafeSearch spoofing                                                                    |
| Resolver       | unbound — localhost-only, DNSSEC-validating recursive resolver                                                                                                                                                                                                                                        |
| Edge           | Caddy — TLS termination for the web endpoint (:443: public page, profile downloads, ACME, HTTP/3) and the wildcard DoH route (`*.dns.nxd.fi` `/dns-query` GET/POST 64 KB → pooled h2c `127.0.0.1:8053` with client SNI in `x-nxd-sni`), SNI-routed TCP pass-through for DoT, CSP/HSTS, PROXY protocol |
| Lookup format  | cdb (constant database) — own TypeScript implementation                                                                                                                                                                                                                                               |
| OS / hardening | Debian 13, ufw rate limits + per-user egress allowlists, unprivileged service users, systemd sandboxing                                                                                                                                                                                               |
| Backups        | tar \| age (asymmetric encryption) to USB disk, verified by an automated restore test                                                                                                                                                                                                                 |
| Deploy         | git is the source of truth; manifest-driven sync, atomic, rollback by commit                                                                                                                                                                                                                          |

## Engineering highlights

- **Production-hardened** — one secret name per profile is the credential for both DoH and DoT (plus a separate download path); Caddy silently aborts unknown web paths and dnsdist refuses unknown DNS credentials; dnsdist runs unprivileged with its outbound network blocked; Caddy egress is limited to TCP 443 (ACME + DNS API) via ufw owner-match rules.
- **Tested** — 764 automated tests (`node --test`) covering core, commands and server assets; strict TypeScript (erasable syntax only) enforced by `tsc --noEmit`, ESLint `strictTypeChecked` + `perfectionist`, Prettier.
- **Observability without surveillance** — `check`/`details` health checks (including domain-scan entries, review and discovery status), `usage` per-profile counters, `live` real-time traffic view, `why` explaining any block/allow decision by reading the same CDB files dnsdist enforces, `inspect` dumping a user's live record, `scan-queue`/`scan-reports` scan cost and evidence views, `file-check` drift detection on deployed files.
- **Atomic everything** — versioned bundle publishing (stage → verify → rename → flip `current`, keep-3), atomic Lua/file writes, deploy rollback to any commit.
- **Documented decisions** — every architectural choice has a decision record in `docs/plans/decisions/`; the work order lives in `docs/plans/roadmap.md`.

## Repository layout

| Path        | Contents                                                                                                                  |
| ----------- | ------------------------------------------------------------------------------------------------------------------------- |
| `core/`     | Shared TypeScript core: store, CDB, blocklists, profiles, scam scanning, checks, runtime exec wrapper                     |
| `commands/` | CLI entry points (`users/`, `checks/`, `system/`), run directly as `.ts` via Node type stripping                          |
| `server/`   | Server assets: Caddyfile, `dnsdist.conf`, `server/unbound/*.conf`, ufw rules, systemd units, cron, `deploy.ts` + manifest |
| `tests/`    | 764 tests across core, commands and server                                                                                |
| `docs/`     | Knowledge base (`ki/`), Finnish owner manuals (`manual/`), plans and decision records (`plans/`), work log                |

## Development

Requires Node.js 26 (`.node-version`; the project uses [fnm](https://github.com/Schniz/fnm)):

```sh
npm ci
npm run check    # typecheck + lint + format check + tests
```

Local checks only run on the dev machine. Deploy is a separate owner-run step on the server: `deploy [status|dry-run|<commit>]`.

## Status & roadmap

Live in production at home. The current roadmap work finishes the zero-day scam scanner's automation and publishing decisions. Next after that: a self-service API (Fastify) and web app for customers, then redundant VPS nodes with bundle pull over WireGuard for a commercial multi-tenant offering.

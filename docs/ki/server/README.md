---
id: KI-SERVER-INDEX
domain: server
category: overview
tags: [dns, doh, dot, pihole, dnsdist, caddy, unbound]
related_files:
  - server/config.env
  - server/manifest
  - server/links
invariants:
  host: mini (192.168.0.99)
  wan_fqdn: dns.nxd.fi
  dot_wildcard: "*.dns.nxd.fi"
  vpn_subnet: 10.233.34.0/24
  lan_subnet: 192.168.0.0/24
---

# Server Knowledge Index & System Map

Multi-tenant encrypted DNS service (DoH/DoT + plain LAN/VPN DNS) on Debian 13 (`mini`) providing ad/malware filtering and root recursive resolution. Since stage C1 dnsdist owns the whole query path (CDB bundle decides, Pi-hole stopped until C2).

## Knowledge Module Registry

> Global rules: [`../conventions.md`](../conventions.md) (applies to all domains; read first).

| KI ID | File | Core Scope |
| --- | --- | --- |
| `KI-SERVER-01` | [`01-architecture-and-flow.md`](01-architecture-and-flow.md) | Query pipeline, Caddy edge, dnsdist filter/router on the CDB bundle, stopped Pi-hole, unbound root resolver, port map. |
| `KI-SERVER-02` | [`02-profiles-and-filtering.md`](02-profiles-and-filtering.md) | Entity model (`Account` -> `User` -> `Profile`), profile numbering, blocklist categories, `BINDS` plain-DNS binds, SafeSearch spoofing. |
| `KI-SERVER-03` | [`03-security-and-networking.md`](03-security-and-networking.md) | ufw rate limits, process sandboxing (`_dnsdist`), Let's Encrypt DNS-01, DynHost DDNS, CSP. |
| `KI-SERVER-04` | [`04-operations-and-deploy.md`](04-operations-and-deploy.md) | Git declarative deploy (`deploy.ts`; `deploy.sh` exists only inside pre-S11 commits for rollback), schedules, retention, asymmetric `age` backup, DR. |
| `KI-SERVER-05` | [`05-monitoring-and-cli.md`](05-monitoring-and-cli.md) | Observability (`check`, `details`, `usage`, `live`), network/machine alarm flags, triage matrix, CLI command dictionary. |
| `KI-SERVER-06` | [`06-conventions.md`](06-conventions.md) | TypeScript entry points, validation helpers, manifest/links registration, owner deploy flow. |

## Action Guards

Rules that forbid or limit an action, gathered here because the index is read on every task and the modules only when the task touches them. Details in the module named.

- `del-profile` / `del-user` on a bound profile: a `dnsdist.conf` `BINDS` entry serving a LAN device (e.g. the TV box's `/32`) makes the delete refuse — `checkProfileBind` finds the `u/<user>/<profile>` alias in the deployed conf (KI-SERVER-01 §5, KI-SERVER-02).
- `stats=false` profiles have no per-profile counts: never judge them unused from stats (KI-SERVER-05 Daily query stats).
- Query data: ✗turning on Pi-hole query logging or per-query logs; the daily counts are the only query data on purpose (KI-SERVER-05, `docs/ki/conventions.md` → Threat model).
- Public page stats: service totals only, ✗per user or profile data (KI-SERVER-05).
- Service-wide own rules (`own_domains` `level='service'` — what the Pi-hole admin UI rules flattened into): every row keeps its reason in `comment`; manage with `show-domains service` / `deny-domain service` / `del-domain service` — a service-wide allow is refused on purpose (KI-SERVER-02).
- Account rate cap: an account holding `nxd_public` needs no cap or one above the public cap (KI-SERVER-03).
- Blocklists: ✗adding a list whose license forbids paid use (KI-SERVER-02).
- Public page fonts: ✗adding a font without shipping its licence text next to it (KI-SERVER-03).
- Evidence package (`collect-evidence.mts`): contains secrets — ✗sharing or storing it unencrypted (KI-SERVER-05).
- `deploy.sh` inside pre-S11 checkouts: ✗editing it — the `deploy <commit>` rollback path runs it (KI-SERVER-06).

## Topology & Traffic Routing

```
[DoH: :443 /dns-<token>] ---> [Caddy :443 TLS term]      ---(h2c+PROXY v2)---> [dnsdist :8053]
[DoT: :853 <token>.dns]  ---> [Caddy :853 layer4 SNI]    ---(TCP+PROXY v2)---> [dnsdist :8853 TLS term]
[LAN: 192.168.0.0/24 -> :53] --------------------------------------------------> [dnsdist :53]
[VPN: 10.233.34.0/24  -> :53] [loopback :53] ---------------------------------->        |
           [Token/BINDS -> users.cdb | Rate Limits | decide port (own>categories) |
            Kids SafeSearch (config.cdb safe/) | Response CNAME uncloak]             |
                                                                                      v
                                                                               [unbound :5335]
                                                                               (local-names.conf:
                                                                                mini / pi.hole /
                                                                                *.lan / PTR)
                                                                                      |
                                                                               [Root / TLD Servers]
```

## Component Interconnect Matrix

| Component | Inbound Interface | Protocol / Format | Upstream Forward Target | Security / Isolation Boundary |
| --- | --- | --- | --- | --- |
| **Caddy** | `0.0.0.0:443`, `0.0.0.0:853` | HTTPS (DoH), TLS SNI (DoT) | `127.0.0.1:8053` (h2c), `127.0.0.1:8853` (TCP) | Root / drop invalid (`abort`), PROXY v2, admin API unix socket only (`/run/caddy/admin.sock`), profile download `Cache-Control: no-store` |
| **dnsdist** | `127.0.0.1:8053`, `127.0.0.1:8853`, `127.0.0.1:53`, `192.168.0.99:53`, `10.233.34.1:53` | h2c + PROXY v2, TLS + PROXY v2, plain DNS | `127.0.0.1:5335` (unbound) | `_dnsdist` user, outbound net blocked, CDB bundle (`/var/lib/nxd/bundle/current/`) |
| **Pi-hole FTL**| — (stopped since C1; kept installed until C2-3 for rollback) | — | — | No live config; the bundle replaced it |
| **unbound** | `127.0.0.1:5335` | Standard DNS | Authoritative DNS hierarchy | Localhost-only, strict DNSSEC, QNAME min, local-names (`mini`, `pi.hole`, `*.lan`, PTR) |

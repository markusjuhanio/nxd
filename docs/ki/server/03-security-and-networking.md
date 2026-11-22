---
id: KI-SERVER-03
domain: server
category: security
tags: [security, ufw, caddy, ovh, dynhost, tls, rate-limiting, hardening]
related_files:
  - server/ufw/before.rules
  - server/ufw/before6.rules
  - server/ssh/00-hardening.conf
  - server/ssh/10-no-password.conf
  - commands/system/ovh-dyn.ts
  - core/system/ovh-dyn.ts
  - commands/system/sync-dnsdist-cert.ts
  - core/system/sync-dnsdist-cert.ts
  - server/caddy/public-root.caddy
---

# Security, Hardening & Network Management

Defense-in-depth posture: minimal attack surface, 3-tier rate limiting, system sandboxing, and automated DNS-01 ACME certificate sync.

## 1. Attack Surface Reduction & Process Isolation

| Boundary | Mechanism / Rule | Enforcement Point |
| --- | --- | --- |
| **WAN Exposure** | Exposed: `TCP 80`, `443`, `8443`, `853` and `UDP 443` (Caddy, HTTP/3) and `UDP 51820` (WireGuard). `TCP 8443` is dnsdist's public DoH listener since roadmap 4f — the profile DoH URL is portless so profile clients arrive via Caddy `:443` `/dns-query`; `:8443` stays exposed for clients using an explicit port (production fix 2026-11-22). | Gateway port forwarding + ufw (`ufw allow 443/udp`); UDP 443 has the same per-IP limits as TCP (`connlimit` 200, new flows via `--ctstate NEW` 120/min). |
| **Silent Dropping** | Invalid Caddy requests hit `abort` (zero headers/banners) — including the old `/dns-*` DoH URLs, which die at the catch-all since roadmap 4f. DoH/DoT credential misses get `REFUSED` inside dnsdist. WireGuard drops unauthenticated handshakes silently. | Caddy route match / dnsdist decision / kernel WireGuard module. |
| **Admin Protection** | SSH (`TCP 22`) and unbound control bind only to LAN (`192.168.0.0/24`) and WireGuard (`10.233.34.0/24`). | `/etc/ufw/user.rules`. |
| **dnsdist Sandboxing** | Runs as system user `_dnsdist`. Outbound network traffic is blocked via iptables `owner-match`, except `86.54.11.1:53` UDP+TCP (the DNS4EU fallback, roadmap 4c) — replies on service ports are also accepted (the same guarded accepts as Caddy Egress below; no new outbound connection passes). Leak attempts log `[DNSDIST-OUT]` to kernel. | `/etc/ufw/before.rules`. |
| **Caddy Egress** | Runs as the `caddy` user. Outbound network traffic is limited via iptables `owner-match` to TCP 443 (ACME + OVH DNS-01 API) and TCP 80 (OCSP staple fetches — Let's Encrypt responders are HTTP-only); replies on service ports are accepted (`! --syn`/`ctstate` guards keep the accepts off new outbound connections), so `[CADDY-OUT]` marks a genuine new egress attempt — the old reply/hairpin keepalive noise no longer logs. | `/etc/ufw/before.rules`. |
| **SSH Hardening** | `PermitRootLogin no`, `PasswordAuthentication no`, public-key auth only. | `/etc/ssh/sshd_config.d/00-hardening.conf` + `10-no-password.conf`. |
| **Sudo Retention** | Password cached for 15 minutes. | `/etc/sudoers.d/10-timeout`. |
| **Profile Generation** | Output directory and mobileconfig owned by root via `install -d/-m`; closes symlink race in `updateProfile` (`core/profiles/mobileconfig.ts`). | `core/profiles/mobileconfig.ts`. |
| **Profile Download** | Caddy serves mobileconfig with `Cache-Control: no-store` header to prevent browser caching. | `server/caddy/Caddyfile`. |
| **Name Validation** | Account ids restricted to `^[a-z][a-z0-9]{1,15}$`, user names to `^[a-z][a-z0-9]{0,15}$` (both letter start, no `_`); full user ids `[a-z0-9_]+`, other names `[a-z0-9]+`. Enforced via `validAccountId`/`validUserName`/`validUserId`/`validName` in `core/pure/validate.ts` (`add-account`, `add-user`, `add-profile`, `del-profile`, `del-account`) to prevent injection attacks. | `core/pure/validate.ts`. |

## 2. Multi-Tier Rate Limiting Matrix

Traffic traverses three defensive tiers before reaching recursive backend services:

```
Packet -> [Tier 1: ufw firewall] -> [Tier 2: Caddy timeouts (:443 web + wildcard /dns-query)] -> [Tier 3: dnsdist token buckets]
```

DoH splits: the portless profile URL (`https://<sni>/dns-query`) lands on Caddy `:443` `/dns-query` — GET/POST-only, 64 KB body cap and the HTTP timeouts apply there — then h2 to dnsdist `:8443`; clients dialing an explicit `:8443` bypass Tier 2 entirely (dnsdist session defaults — the Caddy-side DoH limits never applied to that path).

| Tier | Enforcer | Scope | Quotas & Limits | Violation Action |
| --- | --- | --- | --- | --- |
| **Tier 1** | `ufw` / iptables | Per client IP | Max 200 concurrent TCP connections (:80/:443/:853/:8443). Max 120 new conns/min (:443/:853/:8443). LAN whitelisted. | Connection drop. |
| **Tier 2** | Caddy Engine | Per HTTP connection on :443 (web + `*.{$DOMAIN}` `/dns-query`; direct DoH `:8443` still bypasses) | `read_header: 10s`, `read_body: 10s`, `write: 30s`, `idle: 2m`. | Connection drop. |
| **Tier 3** | dnsdist Lua | Per IP (`_ip`) | `config.cdb` `ip` key, read once at config load (set with `rate-limit ip <qps>`; applies on dnsdist restart; 50 qps if unset; current value: `rate-limit`) pooled across all profiles from client IP. DoH via Caddy `:443` arrives from `127.0.0.1` (the pre-4f `:8053` hop's shape — aggregation unchanged); direct `:8443` clients keep their real IP. Capacity fills at QPS, burst up to $2 \times \text{QPS}$. | `DNSAction.Refused` + log to `/run/dnsdist/ratelimit.stats`. |
| | dnsdist Lua | Per User Profile | Default 50 qps (burst buffer up to 100 qps). | `DNSAction.Refused`. |
| | dnsdist Lua | Per Account (`@<acct>`) | Default 150 qps pooled across all member user profiles. RULE: an account holding `nxd_public` needs no cap or one above the public cap. | `DNSAction.Refused`. |

## 3. Dynamic DNS (OVH DynHost)

Residential dynamic WAN IPv4 tracking via automated daemon:
- **DNS Hierarchy**:
  - `dns.nxd.fi`: Managed `A` record tracking dynamic WAN IPv4.
  - `*.dns.nxd.fi`: `CNAME` pointing to `dns.nxd.fi` (wildcard target for DoT SNI).
  - `nxd.fi`: Root domain reserved for static site & MX/SPF.
- **Daemon Spec**:
  - Script: [`commands/system/ovh-dyn.ts`](../../../commands/system/ovh-dyn.ts).
  - Schedule: Runs every 5 minutes via cron (`/etc/cron.d/nxd`).
  - Auth: HTTP Basic Auth against OVH DynHost API via credentials in `/etc/ovh-dynhost.env` (`chmod 600`).
  - Log: `/var/log/ovh-dyn.log` (latest response only); responses other than `nochg` written to systemd journal (`journalctl -t ovh-dyn`); failures add a diagnosis on the same line: `fetch <tag> · router ok|fail · internet ok|fail · dns ok|fail` — `<tag>` is `ok` (answer received), `timeout` or a system error code like `ENOTFOUND` (probes: ping default gateway, ping 1.1.1.1, `getent hosts www.ovh.com`).
  - Alert Threshold: `check` flags `CHECK ovh-dyn` if log is older than 15 minutes or contains API errors.

## 4. Wildcard TLS Architecture & dnsdist Sync

All DoT hostnames (`<16-hex>.dns.nxd.fi`) — and since roadmap 4f the DoH endpoints on the same names — are secured via single wildcard certificate (`*.dns.nxd.fi`).

### ACME DNS-01 Flow in Caddy
1. Caddy connects to OVH API using token in `/etc/caddy/ovh.env` (scoped strictly to zone `nxd.fi`).
2. Generates TXT record `_acme-challenge.dns.nxd.fi`.
3. Let's Encrypt verifies challenge and issues 90-day wildcard certificate into `/var/lib/caddy/`.
4. Caddy cleans up TXT record. Renewal triggers automatically 30 days prior to expiry.

### Synchronization to dnsdist
- **Reason**: DoT TLS passes through Caddy raw on port 853 and is terminated directly by dnsdist on port 8853; DoH TLS terminates at dnsdist on `0.0.0.0:8443` — reached via Caddy's `:443` `/dns-query` route for the portless profile URL (TLS terminated by Caddy, re-encrypted h2 with the client SNI as `tls_server_name`) and directly by explicit-`:8443` clients (production fix 2026-11-22).
- **Sync Script**: [`commands/system/sync-dnsdist-cert.ts`](../../../commands/system/sync-dnsdist-cert.ts).
- **Schedule**: Every Sunday at 04:00 via cron.
- **Actions**: Copies certificates from `/var/lib/caddy/` to `/etc/dnsdist/tls/`, sets ownership `root:_dnsdist 640`, and restarts dnsdist.
- **Alert Threshold**: `check` flags `CHECK dot-cert` if certificate is within 21 days of expiry.

## 5. Public Static Landing Page Hardening

When enabled (`public-page on`), portal served from `/srv/public-root` enforces strict browser isolation:
- **Zero Third-Party Assets**: All fonts (Roboto Condensed headings, Open Sans body) locally hosted (source `server/public/fonts/`, copied by `build-public-page` to `/srv/public-root/fonts/`), one `@font-face` per weight. Licence texts ship next to the fonts (Open Sans = OFL-1.1, Roboto Condensed = Apache-2.0); INVARIANT: a new font needs a licence text there too. No external CDN calls.
- **Content Security Policy (CSP)**: `default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; font-src 'self'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` (`connect-src` for `/stats.json`).
- **Security Headers**: HSTS, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, `-Server`.
- **Stats**: page fetches `/stats.json` every 60 s (service totals only, see KI-SERVER-05); hidden without JavaScript or data.
- **Search Engine Blocking**: `noindex, nofollow` enforced via meta tags and Caddy HTTP response headers.

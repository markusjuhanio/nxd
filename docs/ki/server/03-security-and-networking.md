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
  - server/system/sudoers-20-nxd-api
  - commands/api/api-ctl.ts
  - api/server/ctl.ts
  - api/routes/reportRoutes.ts
  - api/server/ratelimit.ts
  - api/server/server.ts
  - commands/system/ovh-dyn.ts
  - commands/system/wg-psk.ts
  - core/system/wireguard.ts
  - core/system/dyndns.ts
  - commands/system/sync-dnsdist-cert.ts
  - core/dnsdist/dnsdist.ts
  - server/caddy/public-root.caddy
---

# Security, Hardening & Network Management

Defense-in-depth posture: minimal attack surface, 3-tier rate limiting, system sandboxing, and automated DNS-01 ACME certificate sync.

## 1. Attack Surface Reduction & Process Isolation

| Boundary | Mechanism / Rule | Enforcement Point |
| --- | --- | --- |
| **WAN Exposure** | Exposed: `TCP 80`, `443`, `853` and `UDP 443` (Caddy, HTTP/3) and `UDP 51820` (WireGuard — no rate limit on it: accepted 2026-11-25, WireGuard drops bad handshakes silently anyway). The profile DoH URL is portless so all DoH clients arrive via Caddy `:443` `/dns-query`; dnsdist's own DoH listener is loopback h2c `:8053` only — the public `:8443` TLS listener was retired (2026-11-22). | Gateway port forwarding + ufw (`ufw allow 443/udp`); UDP 443 has the same per-IP limits as TCP (`connlimit` 200, new flows via `--ctstate NEW` 120/min). |
| **Silent Dropping** | Invalid Caddy requests hit `abort` (zero headers/banners) — including the old `/dns-*` DoH URLs, which die at the catch-all since roadmap 4f. DoH/DoT credential misses get `REFUSED` inside dnsdist. WireGuard drops unauthenticated handshakes silently. | Caddy route match / dnsdist decision / kernel WireGuard module. |
| **Admin Protection** | SSH (`TCP 22`) accepts only LAN (`192.168.0.0/24`) and WireGuard (`10.233.34.0/24`) — unbound has no control interface and binds loopback only. | `/etc/ufw/user.rules`. |
| **dnsdist Sandboxing** | Runs as system user `_dnsdist`. Outbound network traffic is blocked via iptables `owner-match`, except `86.54.11.1:53` UDP+TCP (the DNS4EU fallback, roadmap 4c) — replies on service ports are also accepted (the same guarded accepts as Caddy Egress below; no new outbound connection passes). Leak attempts log `[DNSDIST-OUT]` to kernel. | `/etc/ufw/before.rules`. |
| **Caddy Egress** | Runs as the `caddy` user. Outbound network traffic is limited via iptables `owner-match` to TCP 443 (ACME + OVH DNS-01 API), TCP 80 (OCSP staple fetches — Let's Encrypt responders are HTTP-only) and UDP/TCP 53 (the ACME DNS-01 propagation check queries the zone's authoritative nameservers directly — without it a dns-01 renewal can never complete); replies on service ports are accepted (`! --syn`/`ctstate` guards keep the accepts off new outbound connections), so `[CADDY-OUT]` marks a genuine new egress attempt — the old reply/hairpin keepalive noise no longer logs. | `/etc/ufw/before.rules`. |
| **SSH Hardening** | `PermitRootLogin no`, `PasswordAuthentication no`, `KbdInteractiveAuthentication no`, public-key auth only; `MaxAuthTries 3`, `X11Forwarding`/`AllowTcpForwarding`/`AllowAgentForwarding` all `no` (no ssh tunnels in use). Key exchange negotiates the `mlkem768x25519-sha256` post-quantum hybrid (verified 2026-12-05, roadmap 12 stage 7 — the admin Mac needed `KexAlgorithms +mlkem768x25519-sha256` under `Host mini 192.168.0.99` in `~/.ssh/config`, its default order put `ecdh-sha2-nistp256` first); `KexAlgorithms` stays at OpenSSH defaults on the server — a restriction waits until access recovery is certain. | `/etc/ssh/sshd_config.d/00-hardening.conf` + `10-no-password.conf`. |
| **Sudo Retention** | Password cached for 15 minutes. | `/etc/sudoers.d/10-timeout`. |
| **API Sudo** | `nxd-api` may run only `/usr/bin/node /opt/nxd/commands/api/api-ctl.ts *` without a password; the command whitelists actions (`check`, `getAccount`, `getAccountUsers`, `getUser`, `getUsers`, `submitScan`) and prints JSON. | `/etc/sudoers.d/20-nxd-api`. |
| **Public Report Endpoint** | The api service (`127.0.0.1:8080`, loopback only) is reachable from the internet on exactly one route: Caddy's `{$ROOT_DOMAIN}` block proxies `POST /api/report` and aborts everything else, including all other `/api/*` paths. The route answers `200 {host, status}` (`blocked`/`nonexistent`/`official`/`whitelisted`/`received` — internal scan kinds collapse into `received`) and reports land in the scan queue with `source='web'`; a report alone never blocks anything. Anti-abuse: in-memory sliding-window limits per-IP `10/hour` + global `200/day` (`api/server/ratelimit.ts`, reset on restart, `429` over the limit), a honeypot field and a ~3 s time-trap on the form — no CAPTCHA. Reporter IP: `trustProxy: true` reads Caddy's rewritten `X-Forwarded-For` (safe only because the api binds loopback — a direct `:8080` exposure would make it spoofable), the limiter keeps it in memory, and `disableRequestLogging` (function form, `api/server/server.ts`) silences every automatic per-request api log line for this route while its error handler never uses `request.log` — the only IP record stays the standard Caddy access log (≤24 h, already disclosed). | `server/caddy/Caddyfile` `@report`, `api/routes/reportRoutes.ts`, `api/server/server.ts`. |
| **WireGuard PSKs** | Every peer carries a unique `PresharedKey` inside the Noise handshake (PiVPN creates one per client) — a server private-key-only compromise cannot decrypt recorded handshakes. `wg-psk` inventories, rotates, verifies and rolls back per-peer keys; secret values never reach command output, argv, git or logs (the runtime update hands `wg set` the key file path). Rollback copies under `/etc/wireguard/psk-backups/` hold only the old shared key — no client private key — root-only (600/700), inside the encrypted backup set and the file-check watched paths. | `commands/system/wg-psk.ts` + `core/system/wireguard.ts`; rotation state `/etc/wireguard/psk-state/`. |
| **Profile Generation** | Output directory and mobileconfig owned by root via `install -d/-m`; closes symlink race in `updateProfile` (`core/profiles/mobileconfig.ts`). | `core/profiles/mobileconfig.ts`. |
| **Profile Download** | Caddy serves mobileconfig with `Cache-Control: no-store` to prevent browser caching plus the same security `header {}` set the public page carries (§5: `X-Robots-Tag`, `Strict-Transport-Security`, `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy`, `Content-Security-Policy`, `-Server` — conventions.md → Repo checklist). | `server/caddy/Caddyfile`. |
| **Access-Log Masking** | The Caddy access log masks secrets in the logged `uri` and `request>headers>Referer` (a client-sent Referer can carry the same values): the `p-<hex>` profile-download token (shows `/p-MASKED/...`) and the `dns` query-param value (`dns=MASKED`) — `regexp` filters inside `format filter` (Caddy's filter encoder cannot mix `regexp` with other filter types; multiple `regexp` lines merge — needs Caddy ≥ 2.11). | `server/caddy/Caddyfile` `format filter`. |
| **systemd Sandboxing** | Drop-ins harden both daemons: `NoNewPrivileges=yes`, `ProtectHome=yes`, `ProtectSystem=strict` + `ReadWritePaths` (`caddy`: `/var/lib/caddy /var/log/caddy` — ACME state + access log; `dnsdist`: `/run/dnsdist /run/nxd-debug /var/lib/nxd-stats /var/lib/nxd-threats` — its only write paths, all tmpfiles-created; dnsdist adds `PrivateTmp=yes`). F4 added `PrivateDevices=yes`, `ProtectKernelTunables=yes`, `ProtectKernelModules=yes`, `ProtectControlGroups=yes`, `RestrictAddressFamilies` (caddy `AF_UNIX AF_INET AF_INET6 AF_NETLINK` — Go reads interface addresses over netlink; dnsdist without `AF_NETLINK`), `LockPersonality=yes` and `ProtectClock=yes` to both drop-ins, plus `PrivateTmp=yes` and `LimitNOFILE=16384` for caddy (dnsdist had both already). | `server/systemd/caddy.service.d/hardening.conf`, `server/systemd/dnsdist.service.d/hardening.conf`. |
| **Name Validation** | Account ids restricted to `^[a-z][a-z0-9]{1,15}$`, user names to `^[a-z][a-z0-9]{0,15}$` (both letter start, no `_`); other names `[a-z0-9]+`. A user is always the `(account, name)` pair — commands take both as separate arguments, so there is no composite-id validator. Enforced via `validAccountId`/`validUserName`/`validName` in `core/pure/validate.ts` (`add-account`, `add-user`, `add-profile`, `del-profile`, `del-account`) to prevent injection attacks. | `core/pure/validate.ts`. |

## 2. Multi-Tier Rate Limiting Matrix

Traffic traverses three defensive tiers before reaching recursive backend services:

```
Packet -> [Tier 1: ufw firewall] -> [Tier 2: Caddy timeouts (:443 web + wildcard /dns-query)] -> [Tier 3: dnsdist token buckets]
```

DoH: the portless profile URL (`https://<sni>/dns-query`) lands on Caddy `:443` `/dns-query` — GET/POST-only, 64 KB body cap and the HTTP timeouts apply there — then pooled h2c to dnsdist `127.0.0.1:8053`; no DoH path bypasses Tier 2 (the explicit-`:8443` bypass is gone with the listener).

| Tier | Enforcer | Scope | Quotas & Limits | Violation Action |
| --- | --- | --- | --- | --- |
| **Tier 1** | `ufw` / iptables | Per client IP (per /64 source network on IPv6 — `--connlimit-mask 64`/`--hashlimit-srcmask 64` in `before6.rules`) | Max 200 concurrent connections (TCP :80/:443/:853 and UDP :443 — HTTP/3 counts conntrack flows). Max 120 new conns/min (TCP :443/:853 and UDP :443). LAN whitelisted on IPv4 (`! -s 192.168.0.0/24` in `before.rules`); the `before6.rules` rate-limit block needs no LAN exemption — the LAN has no public IPv6. | Connection drop. |
| **Tier 2** | Caddy Engine | Per HTTP connection on :443 (web + `*.{$DOMAIN}` `/dns-query` — every DoH client lands here) | `read_header: 10s`, `read_body: 10s`, `write: 30s`, `idle: 2m`. | Connection drop. |
| **Tier 3** | dnsdist Lua | Per IP (`_ip`) | `config.cdb` `ip` key, read once at config load (set with `rate-limit ip <qps>`; applies on dnsdist restart; 50 qps if unset; current value: `rate-limit`) pooled across all profiles from client IP. DoH via Caddy `:443` counts the real client IP — `addDOHLocal` trusts `X-Forwarded-For` (`trustForwardedForHeader`), which Caddy sets after discarding client-sent values. Capacity fills at QPS, burst up to $2 \times \text{QPS}$. | `DNSAction.Refused` + log to `/run/dnsdist/ratelimit.stats`. |
| | dnsdist Lua | Per User Profile (`acct/user` — set with `rate-limit <account> <user> <qps>`; the bucket key is `acct/user/profile`) | Default 50 qps (burst buffer up to 100 qps). | `DNSAction.Refused`. |
| | dnsdist Lua | Per Account (`@<acct>`) | Default 150 qps pooled across all member user profiles. RULE: an account holding the `(nxd, public)` user needs no cap or one above the public cap. | `DNSAction.Refused`. |
| | dnsdist | Per TCP connection (DoT `:8853`, DoH h2c `:8053`, plain `:53` TCP) | `setTCPRecvTimeout(30)`: 30 s idle between queries (dnsdist default 2 s). | Connection drop. |

## 3. Dynamic DNS (OVH DynHost)

Residential dynamic WAN IPv4 tracking via automated daemon:
- **DNS Hierarchy**:
  - `dns.nxd.fi`: Managed `A` record tracking dynamic WAN IPv4.
  - `*.dns.nxd.fi`: `CNAME` pointing to `dns.nxd.fi` (wildcard target for DoT SNI).
  - `nxd.fi`: Root `A` record tracking the same WAN IPv4 — a second DynHost-managed record (TTL 60) under the same DynHost login; serves the public page; MX/SPF unchanged. `www.nxd.fi` is not covered (no record, no site — connections abort).
- **Daemon Spec**:
  - Script: [`commands/system/ovh-dyn.ts`](../../../commands/system/ovh-dyn.ts).
  - Schedule: Runs every 5 minutes via cron (`/etc/cron.d/nxd`).
  - Auth: HTTP Basic Auth against OVH DynHost API (`https://www.ovh.com/nic/update?system=dyndns&hostname=<name>`) via credentials in `/etc/ovh-dynhost.env` (`chmod 600`) — one pair `DYNHOST_LOGIN`/`DYNHOST_PASSWORD` covers both names (owner-verified 2026-12-05).
  - Record names: the two DynHost hostnames stay hard-coded literals in `core/system/dyndns.ts` (the `targets` array) until roadmap item 7's per-host settings (Repo checklist).
  - Log: `/var/log/ovh-dyn.log` — one labeled `<hostname> <response>` line per record (e.g. `nxd.fi good 198.51.100.81`; an empty response is written as `no response`). Journal (`journalctl -t ovh-dyn`): a `good` answer logs the labeled line, `nochg` stays silent; on any failure the router/internet/dns probes run once and each failed target gets one line `<host> <resp> · fetch <tag> · router ok|fail · internet ok|fail · dns ok|fail` — `<tag>` is `ok` (answer received), `timeout` or a system error code like `ENOTFOUND` (probes: ping default gateway, ping 1.1.1.1, `getent hosts www.ovh.com`).
  - Alert Threshold: `check` flags `CHECK ovh-dyn` if the log is missing/empty, older than 15 minutes, or any non-empty line lacks a `good`/`nochg` word.

## 4. Wildcard TLS Architecture & dnsdist Sync

All DoT hostnames (`<16-hex>.dns.nxd.fi`; profiles created during F4's window carry the 32-hex shape — both stay valid) — and since roadmap 4f the DoH endpoints on the same names — are secured via single wildcard certificate (`*.dns.nxd.fi`).

### ACME DNS-01 Flow in Caddy
1. Caddy connects to OVH API using token in `/etc/caddy/ovh.env` (scoped strictly to zone `nxd.fi`).
2. Generates TXT record `_acme-challenge.dns.nxd.fi`.
3. Let's Encrypt verifies challenge and issues 90-day wildcard certificate into `/var/lib/caddy/`.
4. Caddy cleans up TXT record. Renewal triggers automatically 30 days prior to expiry.

Cert key type: ECDSA P-384 via the Caddyfile global option `key_type p384` — it covers every issued cert (three: the `dns.nxd.fi` and `nxd.fi` apex certs via default ACME HTTP-01/TLS-ALPN-01 on :80/:443, plus the `*.dns.nxd.fi` wildcard via OVH DNS-01; the `dns.nxd.fi` apex pair also signs the `.mobileconfig` profiles). A key-type change applies only at the next issuance: forcing it early means deleting the cert dirs under `/var/lib/caddy/.local/share/caddy/certificates/` and restarting Caddy (done 2026-12-04, roadmap 12 stage 3).

TLS version floor: TLS 1.3 minimum on every public endpoint (roadmap 12 stage 5, 2026-12-05) — all three Caddy site `tls {}` blocks import the `(tls_hybrid)` snippet holding `protocols tls1.3`, dnsdist's DoT listener carries `minTLSVersion="tls1.3"` in `addTLSLocal`. A TLS 1.2 ClientHello fails the handshake on `:443` and on the `:853` → `:8853` path; plain `:53` DNS and the loopback h2c `:8053` hop have no TLS. Key exchange on `:443` is hybrid-only since roadmap 12 stage 6a (2026-12-05): the same `(tls_hybrid)` snippet carries `curves x25519mlkem768`, so a ClientHello offering only classical groups fails there too; the `:853` → `:8853` DoT path still accepts classical groups — `ecdheCurves` needs dnsdist ≥2.2.

### Synchronization to dnsdist
- **Reason**: DoT TLS passes through Caddy raw on port 853 and is terminated directly by dnsdist on port 8853. (DoH no longer needs the cert at dnsdist — since the public `:8443` listener retired, DoH reaches dnsdist as loopback h2c `:8053` with the credential in the `x-nxd-sni` header.)
- **Sync Script**: [`commands/system/sync-dnsdist-cert.ts`](../../../commands/system/sync-dnsdist-cert.ts).
- **Schedule**: Every Sunday at 04:00 via cron.
- **Actions**: Verifies the source pair with `openssl` before touching anything (both files parse; cert and key public keys must match — a bad pair fails the command and dnsdist keeps the old cert), then copies the certificates from `/var/lib/caddy/` to `/etc/dnsdist/tls/`, sets ownership `root:_dnsdist 640`, and restarts dnsdist.
- **Alert Threshold**: `check` flags `CHECK dot-cert` if certificate is within 21 days of expiry.

## 5. Public Static Landing Page Hardening

When enabled (`public-page on`), portal served from `/srv/public-root` on `https://nxd.fi` (the `{$ROOT_DOMAIN}` site, `import /etc/caddy/public-root.caddy` — `dns.nxd.fi/` aborts) enforces strict browser isolation; its profile download links are absolute `https://dns.nxd.fi/p-<hex>/nxd_doh.mobileconfig` (single producer `mobileconfigUrl` in `core/pure/doh.ts`):
- **Zero Third-Party Assets**: All fonts (Roboto Condensed headings, Inter body) locally hosted (source `server/public/fonts/`, copied by `build-public-page` to `/srv/public-root/fonts/`), one `@font-face` per weight. Licence texts ship next to the fonts (Inter = OFL-1.1, Roboto Condensed = Apache-2.0); INVARIANT: a new font needs a licence text there too. No external CDN calls.
- **Content Security Policy (CSP)**: `default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; font-src 'self'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` (`connect-src` for `/stats.json`).
- **Security Headers**: HSTS, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, `-Server`.
- **Stats**: page fetches `/stats.json` every 60 s (service totals only, see KI-SERVER-05); hidden without JavaScript or data.
- **Report form**: a "report a scam site" section (EN + FI) posts `{domain, website}` as JSON to `/api/report` (`connect-src 'self'` already covers it). The markup shows only with JavaScript (`html.js` gate like `.tabs`); without JS the section shows the `mailto:` fallback. A hidden `website` honeypot field answers bots with a fake `received`, and submits faster than ~3 s after page load are rejected (time-trap). One of five localized status messages is shown; network/`429` errors get a generic "email us instead" line. The privacy `<details>` (EN + FI) states: reported site addresses are stored for checking (queued reports expire after 7 days, scan records are kept), the reporter IP is used for rate limiting in memory and not written to api logs, and the existing "IP logged for preventing abuse, at most 24 hours" covers the Caddy access log.
- **Search Engine Blocking**: `noindex, nofollow` enforced via meta tags and Caddy HTTP response headers.

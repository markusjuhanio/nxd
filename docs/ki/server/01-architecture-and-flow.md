---
id: KI-SERVER-01
domain: server
category: architecture
tags: [caddy, dnsdist, pihole, unbound, doh, dot, proxy-protocol, ecs]
related_files:
  - server/caddy/Caddyfile
  - server/dnsdist/dnsdist.conf
  - server/unbound/pi-hole.conf
  - server/unbound/hardening.conf
  - server/caddy/public-root.caddy
  - server/dnsdist/test-cdb.conf
---

# Architecture, Components & Query Lifecycle

Pipeline specification: multi-tier DNS resolution where each layer validates and filters early before upstream delegation.

## 1. Host Runtime & Environment

- **Host**: Samsung NF210 netbook | Debian 13 (Trixie) amd64 | Legacy BIOS | ~2 GB RAM | Transcend SSD220S 120 GB SSD.
- **Networking**: Fixed IP `192.168.0.99/24` (`wired` NM profile) | Gateway `192.168.0.1` | Local DNS `127.0.0.1`.
- **System daemons**:
  - `rsyslog`: writes `auth,authpriv.*` events (SSH, sudo, login) straight to `/var/lib/admin-audit/auth.log`; journald stays volatile.
  - `tlp`: Battery/power profile optimization.
  - Pi-hole DHCP: Authoritative DHCP server for LAN `192.168.0.0/24` (router DHCP disabled).

## 2. Port Architecture

| Scope | Port | Daemon | Purpose / Rules |
| --- | --- | --- | --- |
| **Public Inbound** (WAN forwarded) | `TCP 80` | Caddy | HTTP -> HTTPS redirect. |
| | `TCP 443` | Caddy | DoH termination, iOS mobileconfig downloads, static root. |
| | `UDP 443` | Caddy | HTTP/3 (QUIC) for DoH and the pages (`protocols h1 h2 h3`, advertised with `alt-svc`). |
| | `TCP 853` | Caddy | DoT SNI passthrough (layer4). |
| | `UDP 51820` | WireGuard (PiVPN) | Administrative & mobile secure VPN tunnel. |
| **LAN / VPN Inbound** | `TCP 22` | OpenSSH | Limited to `192.168.0.0/24` & `10.233.34.0/24`. |
| | `TCP/UDP 53` | Pi-hole FTL | Direct DNS for local LAN & VPN devices. |
| | `UDP 67,68` | Pi-hole FTL | Authoritative DHCP server. |
| **Internal Loopback** (`127.0.0.1`) | `TCP 8053` | dnsdist | DoH backend (h2c cleartext HTTP/2 + PROXY v2). |
| | `TCP 8853` | dnsdist | DoT backend (TLS terminated by dnsdist + PROXY v2). |
| | `TCP/UDP 5399` | dnsdist | Dummy listener (bind safety; avoids port 53 conflict). |
| | `TCP/UDP 53` | Pi-hole FTL | Group filtering engine (accepts ECS). |
| | `TCP/UDP 5335` | unbound | Recursive validating root resolver. |

## 3. Component Specifications

### 3.1. Caddy (Edge Reverse Proxy & Layer4 Router)
- **Binary**: Compiled via `xcaddy` with `ovh` (DNS-01 ACME) and `layer4` (TCP routing) plugins. On `apt-mark hold`. Maintenance: [`commands/system/update-caddy.ts`](../../../commands/system/update-caddy.ts).
- **Admin API**: Unix socket only at `/run/caddy/admin.sock` (created by `caddy.service.d/admin.conf` with mode 0700). TCP port 2019 disabled; not in expected listeners.
- **Port 443 (DoH)**:
  - Validates URI regex: `^/dns-[0-9a-f]+$`.
  - Rewrites internal URI to `/dns-query`; stores original URI in `X-Orig-Path: {http.request.orig_uri.path}`.
  - Forwards via `h2c` to `127.0.0.1:8053` prepending PROXY Protocol v2 header.
  - Serves iOS profiles directly matching `^/p-[0-9a-f]+/nxd_doh\.mobileconfig$` from `/srv/profile` (`Content-Type: application/x-apple-aspen-config`, `Cache-Control: no-store`).
  - Public page (only while `public-page on`, `server/caddy/public-root.caddy`): `/`, `/fonts/*` from `/srv/public-root`; `/stats.json` from `/run/nxd-public` (`Cache-Control: no-store`) when the file exists.
  - `FAIL_ACTION`: Immediate `abort` (connection dropped without headers/status). Also aborted: DoH methods other than GET/POST, profile download paths with no file. DoH request body max 64 KB (`request_body max_size`, 413).
- **Port 853 (DoT)**:
  - Layer4 TCP routing without TLS termination.
  - Inspects TLS ClientHello SNI; validates match against `*.dns.nxd.fi`.
  - Forwards raw stream to `127.0.0.1:8853` prepending PROXY Protocol v2.
  - `FAIL_ACTION`: Immediate connection drop.

### 3.2. dnsdist (Router, Limiter & ECS Injector)
- **Runtime**: Dedicated user `_dnsdist`. Blocked by ufw `owner-match` from initiating outbound WAN traffic.
- **Dynamic Config**: Evaluates Lua per query; reloads `users.lua`, `limits.lua`, `safesearch.lua` every ~3s without process restarts.
- **Pipeline Logic**:
  1. Unpacks PROXY v2 header to extract real client IP.
  2. Resolves token from `X-Orig-Path` (DoH) or SNI FQDN (DoT).
  3. Checks token bucket limits: IP limit (`_ip`, 50 qps if unset), User profile limit (default 50 qps), Account limit (default 150 qps).
  4. Injects synthetic profile IP into EDNS Option 8 (ECS) as `10.X.Y.Z/32`.
  5. For `kids` profile: checks domain against SafeSearch lookup table. If matched, returns spoofed SafeSearch IP directly (`DNSAction.Spoof`).
  6. `FAIL_ACTION`: Unknown token or rate limit exceeded returns `DNSAction.Refused`.
- **CDB test instance**: `server/dnsdist/test-cdb.conf` is a standalone loopback-only config (`127.0.0.1:39553`, run manually with `--supervised`, never deployed to `/etc/dnsdist`) that proves the `newCDBKVStore` behaviours the roadmap-2b-A4 generator relies on — suffix first-match, explicit `reload()` of an older-mtime file, and bad-file handling. Its fixtures come from `commands/system/cdb-fixture.ts`.

### 3.3. Pi-hole FTL (Filtering Engine)
- **Interface**: `127.0.0.1:53` (loopback) and `192.168.0.99:53` (LAN).
- **Group Policy Mapping**: Maps incoming virtual ECS IP (`10.X.Y.Z`) to configured Gravity Group (`Default`, `ads`, `security`, `kids`, `none`).
- **Filtering Logic**: allow list (exact + regex) -> deny list (exact + regex) -> gravity -> else forward to unbound. RULE: allow always wins. CNAME deep inspection runs on the upstream answer: a CNAME target that is blocked blocks the whole reply.
- **Own Host Name**: `mini`, `pi.hole` and their `.lan` forms answer `192.168.0.99` (`dns.reply.host.force4 true`, `dns.reply.host.IPv4`; `server/pihole/settings`). Default would be the address of the arrival interface, i.e. `127.0.0.1` for DoH/DoT (dnsdist over loopback).
- **Block Response**: Returns `0.0.0.0` (A) or `::` (AAAA).
- **Own Domains**: Pi-hole groups remain the blocking mechanism; the same rules mirror into the store's `own_domains` table (dual-written by `allow-domain`/`deny-domain`/`del-domain`, rebuilt by `own-domains-import`) for the roadmap-2b CDB path — Pi-hole still decides.
- **ECS Strip**: Strips ECS option before upstream dispatch (`127.0.0.1:5335`), preventing token leakage to root/authoritative nameservers.

### 3.4. unbound (Recursive Validating Resolver)
- **Interface**: `127.0.0.1:5335` exclusively.
- **Resolution**: Iterative root-to-authoritative traversal (no external third-party upstreams like Google/Cloudflare).
- **DNSSEC**: Strict validation. Invalid signatures return `SERVFAIL`.
- **Hardening Options**: `hide-identity: yes`, `hide-version: yes`, `qname-minimisation: yes`, `harden-below-nxdomain: yes`.

## 4. Query Lifecycle Sequence

```
Client (DoH :443 or DoT :853)
  │
  ▼ [Caddy]
  ├─ Drop non-matching path or non-matching SNI (abort)
  ├─ DoH: Terminate TLS, preserve path in X-Orig-Path, rewrite /dns-query, bridge via h2c
  ├─ DoT: Passthrough TLS over layer4
  └─ Inject PROXY Protocol v2 header with real Client IP
  │
  ▼ [dnsdist :8053 / :8853]
  ├─ Extract client IP from PROXY v2 -> Check IP rate limit (`_ip`, 50 qps if unset)
  ├─ Lookup token from X-Orig-Path / SNI in users.lua (Missing -> REFUSED)
  ├─ Check User (50 qps) & Account (150 qps) token buckets (Exceeded -> REFUSED)
  ├─ Profile == 'kids' & domain in SafeSearch table -> Return Spoof IP (Done)
  └─ Inject EDNS Option 8 (virtual ECS: 10.X.Y.Z/32) -> Forward to 127.0.0.1:53
  │
  ▼ [Pi-hole FTL :53]
  ├─ Extract ECS IP -> Map to Profile Group (Default, ads, security, kids, none)
  ├─ Match whitelist (Allow) / Match blacklist (0.0.0.0) / Match gravity (0.0.0.0)
  ├─ CNAME uncloak check -> Match blocked target? (0.0.0.0)
  └─ Clean query -> Strip EDNS ECS -> Forward to 127.0.0.1:5335
  │
  ▼ [unbound :5335]
  ├─ Query root/TLD/authoritative nameservers iteratively
  ├─ Validate DNSSEC signature chain (Invalid -> SERVFAIL)
  └─ Return answer back downstream to Client
```

## 5. Alternative Traffic Pathways

- **LAN Clients (`192.168.0.0/24`)**: Configured via Pi-hole DHCP; query `192.168.0.99:53` directly (bypasses Caddy/dnsdist, filtered under `Default` group).
  - A LAN device needing own rules (e.g. a TV box): own user + `allow-domain`/`deny-domain`, then a Pi-hole MAC client (UI) in groups `Default` + `p_<user>_default`. RULE: the client is the device that sends the queries; ✗`del-profile` of that user (drops the group). Not counted in stats, not visible to `debug-user`; `sync-pihole-clients` touches ECS clients only.
- **WireGuard Clients (`10.233.34.0/24`)**: Query `10.233.34.1:53` directly over VPN tunnel.
- **Apple iOS Provisioning**: Request to `https://dns.nxd.fi/p-<hex>/nxd_doh.mobileconfig` served directly from `/srv/profile` by Caddy.

---
id: KI-SERVER-01
domain: server
category: architecture
tags: [caddy, cdb, dnsdist, pihole, unbound, doh, dot, proxy-protocol]
related_files:
  - server/caddy/Caddyfile
  - server/dnsdist/dnsdist.conf
  - server/unbound/local-names.conf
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
  - Router DHCP: Authoritative DHCP server for LAN `192.168.0.0/24` again since stage C1 — hands out `192.168.0.99` as DNS (Pi-hole's DHCP died with pihole-FTL; a C1 rollback re-enables it).

## 2. Port Architecture

| Scope | Port | Daemon | Purpose / Rules |
| --- | --- | --- | --- |
| **Public Inbound** (WAN forwarded) | `TCP 80` | Caddy | HTTP -> HTTPS redirect. |
| | `TCP 443` | Caddy | DoH termination, iOS mobileconfig downloads, static root. |
| | `UDP 443` | Caddy | HTTP/3 (QUIC) for DoH and the pages (`protocols h1 h2 h3`, advertised with `alt-svc`). |
| | `TCP 853` | Caddy | DoT SNI passthrough (layer4). |
| | `UDP 51820` | WireGuard (PiVPN) | Administrative & mobile secure VPN tunnel. |
| **LAN / VPN Inbound** | `TCP 22` | OpenSSH | Limited to `192.168.0.0/24` & `10.233.34.0/24`. |
| | `TCP/UDP 53` | dnsdist | Direct DNS for local LAN (`192.168.0.99`) & VPN (`10.233.34.1`) devices — stage C1. |
| | `UDP 67,68` | router | DHCP lives on the router again while pihole-FTL is stopped (C1). |
| **Internal Loopback** (`127.0.0.1`) | `TCP 8053` | dnsdist | DoH backend (h2c cleartext HTTP/2 + PROXY v2). |
| | `TCP 8853` | dnsdist | DoT backend (TLS terminated by dnsdist + PROXY v2). |
| | `TCP/UDP 53` | dnsdist | Plain-DNS listener for the host itself. |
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

### 3.2. dnsdist (Filter, Limiter & Router — stage C1)
- **Runtime**: Dedicated user `_dnsdist`. Blocked by ufw `owner-match` from initiating outbound WAN traffic.
- **Dynamic Config**: Three `newCDBKVStore`s on `/var/lib/nxd/bundle/current/{blocklist,users,config}.cdb` with `refreshDelay 0` — `maintenance()` polls `current/MANIFEST` once a second, `reload()`s all three on a version change and reports the loaded version to `/run/dnsdist/bundle.version` for `check`'s `Bundle` row.
- **Upstream**: unbound `127.0.0.1:5335` only — no ECS injection anywhere (the profile is decided inside dnsdist since C1).
- **Pipeline Logic** (the rule chain in order):
  1. `MaxQPSIPRule` per-IP limit (`config.cdb` `ip`, 50 qps if unset — read once at config load, so `rate-limit ip` keeps its restart semantics).
  2. Per-thread FFI: credential → `nxdk` tag — `X-Orig-Path` header on DoH, lowercased SNI on DoT, nothing on plain `:53`.
  3. `BINDS` table: source-range rules fill `nxdk` with a `u/<user>/<profile>` alias for credential-less plain-DNS arrivals — `127.0.0.0/8` + LAN `/24` → `u/nxd_markus/default`, the TV box `192.168.0.159/32` → `u/nxd_tv/default` (ordered before the /24), VPN `/24` → `u/nxd_markus/default`.
  4. `users.cdb` tag-keyed lookup → `nxdrec` (the binary v1 record); `blocklist.cdb` exact + nearest-ancestor lookups → `nxdbe`/`nxdbs`.
  5. Per-thread FFI decision (the `core/cdb/decide.ts` port): short/missing record → early `Refused` (unknown credential never reaches unbound); own allow > own deny > blocklist categories; kids SafeSearch name → `nxds`; else `nxdd` allow|block.
  6. `nxds` → `config.cdb` `safe/<target>` lookup → spoofed addresses (`DNSAction.Spoof`; a missing key forwards like the old `safe[target]` miss).
  7. Shared-Lua step: user + account token-bucket limits (record's `u/p` key and `@<acct>`), then allow / spoof-block (`0.0.0.0` A / `::` AAAA / NODATA other) — unknown token or limit → `Refused`.
- **Response path**: `LuaResponseAction` counts forwarded answers and uncloaks CNAME targets the same decision would block, rewriting the whole answer Pi-hole-NULL style (`forgeBlock`).
- **Maintenance()**: bundle watch + daily stats write (keep set = `config.cdb` `statkeys`) + `ratelimit.stats` (10 s) + the debug-file sweep (`dbg/<user>` expiries; `dbgSeen` covers stats-off users between restarts).
- **CDB test instance**: `server/dnsdist/test-cdb.conf` is a standalone loopback-only config (`127.0.0.1:39553`, run manually with `--supervised`, never deployed to `/etc/dnsdist`) that proves the `newCDBKVStore` behaviours the generator relies on — suffix first-match, explicit `reload()` of an older-mtime file, and bad-file handling. Its fixtures come from `commands/system/cdb-fixture.ts`.

### 3.3. Pi-hole FTL (stopped since stage C1 — kept for rollback until C2-3)
- **State**: `systemctl disable --now pihole-FTL` — out of the query path (dnsdist filters via the CDB bundle); still installed so a C1 rollback is `deploy` + `enable --now`. Removal is C2-3's job. Its DHCP server is down too — the router hands out addresses again.
- **Group Policy Mapping** (historical, pre-C1): mapped incoming virtual ECS IP (`10.X.Y.Z`) to configured Gravity Group (`Default`, `ads`, `security`, `kids`, `none`).
- **Filtering Logic** (the shape dnsdist's `decide.ts` port now follows): allow list (exact + regex) -> deny list (exact + regex) -> gravity -> else forward to unbound. RULE: allow always wins. CNAME deep inspection runs on the upstream answer: a CNAME target that is blocked blocks the whole reply.
- **Own Host Name**: `mini`, `pi.hole` and their `.lan` forms now answer `192.168.0.99` from unbound's `local-names.conf` (`local-zone`/`local-data` + `local-ptr`; `dns.reply.host.*` was Pi-hole's equivalent).
- **Block Response**: `0.0.0.0` (A) or `::` (AAAA) — dnsdist spoofs/forges the same shape (`core/checks/why.ts` still recognises it).
- **Own Domains**: the store's `own_domains` table (written by `allow-domain`/`deny-domain`/`del-domain` and the `… drop` cleanups in the delete lifecycles, C2-1 store-only) is the only rule set — encoded into `users.cdb` records where the bundle decides.

### 3.4. unbound (Recursive Validating Resolver)
- **Interface**: `127.0.0.1:5335` exclusively.
- **Resolution**: Iterative root-to-authoritative traversal (no external third-party upstreams like Google/Cloudflare).
- **DNSSEC**: Strict validation. Invalid signatures return `SERVFAIL`.
- **Hardening Options**: `hide-identity: yes`, `hide-version: yes`, `qname-minimisation: yes`, `harden-below-nxdomain: yes`.

## 4. Query Lifecycle Sequence

```
Client (DoH :443 or DoT :853 — or plain :53 on LAN/VPN/loopback)
  │
  ▼ [Caddy — DoH/DoT only]
  ├─ Drop non-matching path or non-matching SNI (abort)
  ├─ DoH: Terminate TLS, preserve path in X-Orig-Path, rewrite /dns-query, bridge via h2c
  ├─ DoT: Passthrough TLS over layer4
  └─ Inject PROXY Protocol v2 header with real Client IP
  │
  ▼ [dnsdist :8053 / :8853 / :53]
  ├─ IP rate limit (MaxQPSIPRule; config.cdb `ip`, 50 qps if unset)
  ├─ Credential → nxdk: X-Orig-Path (DoH) / lowercased SNI (DoT) /
  │   BINDS source range → u/<user>/<profile> alias (plain :53)
  ├─ users.cdb lookup → record (missing/short -> REFUSED early)
  ├─ blocklist.cdb exact + ancestor lookups -> FFI decision
  │   (own allow > own deny > categories; decide.ts port)
  ├─ Profile == 'kids' & SafeSearch name -> safe/<target> lookup -> Spoof
  ├─ User & Account token buckets (Exceeded -> REFUSED)
  └─ Allow -> Forward to 127.0.0.1:5335 (no ECS — profile already decided)
  │
  ▼ [unbound :5335]
  ├─ local-names.conf answers mini / pi.hole / *.lan / the PTR
  ├─ Query root/TLD/authoritative nameservers iteratively
  ├─ Validate DNSSEC signature chain (Invalid -> SERVFAIL)
  └─ Return answer back downstream
  │
  ▼ [dnsdist response path]
  ├─ Count the answer (stats keys; _all always)
  └─ CNAME uncloak: a blocked target -> forge the 0.0.0.0/::/NODATA answer
```

## 5. Alternative Traffic Pathways

- **LAN Clients (`192.168.0.0/24`)**: Query `192.168.0.99:53` — dnsdist's plain-DNS listener; the `BINDS` table maps the LAN range to `u/nxd_markus/default`, so LAN devices run the main profile's categories, own rules and stats.
  - A LAN device needing its own profile (e.g. the TV box): a narrower source range in `BINDS` — `192.168.0.159/32` → `u/nxd_tv/default`, ordered before the /24. RULE: a `u/<user>/<profile>` alias bound in `dnsdist.conf` makes `del-profile`/`del-user` refuse the profile (`checkProfileBind`) — unbind in the conf first, or the device's DNS silently breaks.
- **WireGuard Clients (`10.233.34.0/24`)**: Query `10.233.34.1:53` over the tunnel; `BINDS` maps the range to `u/nxd_markus/default` like the LAN.
- **Loopback (`127.0.0.1`)**: Mini's own resolver queries `127.0.0.1:53`; `BINDS` maps `127.0.0.0/8` to `u/nxd_markus/default`. RULE: the plain `:53` frontends carry `enableProxyProtocol=false` — dnsdist 2.x enables PROXY parsing by default and `127.0.0.1` is a PROXY source for the DoH/DoT ACL, so direct loopback queries would be dropped as malformed PROXY headers.
- **Local names**: `mini`, `pi.hole`, `*.lan` and the `192.168.0.99` PTR are answered by unbound's `local-names.conf` (Pi-hole's `dns.reply.host` replacement since C1) — they resolve like any forwarded name.
- **Apple iOS Provisioning**: Request to `https://dns.nxd.fi/p-<hex>/nxd_doh.mobileconfig` served directly from `/srv/profile` by Caddy.

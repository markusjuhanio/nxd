---
id: KI-SERVER-01
domain: server
category: architecture
tags: [caddy, cdb, dnsdist, unbound, doh, dot, proxy-protocol]
related_files:
  - server/caddy/Caddyfile
  - server/dnsdist/dnsdist.conf
  - server/unbound/local-names.conf
  - server/unbound/resolver.conf
  - server/unbound/hardening.conf
  - server/caddy/public-root.caddy
  - server/dnsdist/test-cdb.conf
  - server/ufw/before.rules
---

# Architecture, Components & Query Lifecycle

Pipeline specification: multi-tier DNS resolution where each layer validates and filters early before upstream delegation.

## 1. Host Runtime & Environment

- **Host**: Samsung NF210 netbook | Debian 13 (Trixie) amd64 | Legacy BIOS | ~2 GB RAM | Transcend SSD220S 120 GB SSD.
- **Networking**: Fixed IP `192.168.0.99/24` (`wired` NM profile) | Gateway `192.168.0.1` | Local DNS `127.0.0.1`.
- **System daemons**:
  - `rsyslog`: writes `auth,authpriv.*` events (SSH, sudo, login) straight to `/var/lib/admin-audit/auth.log`; journald stays volatile.
  - `tlp`: Battery/power profile optimization.
  - Router DHCP: Authoritative DHCP server for LAN `192.168.0.0/24` — hands out `192.168.0.99` as DNS (pihole-FTL's DHCP ended with the C1 removal).

## 2. Port Architecture

| Scope | Port | Daemon | Purpose / Rules |
| --- | --- | --- | --- |
| **Public Inbound** (WAN forwarded) | `TCP 80` | Caddy | HTTP -> HTTPS redirect. |
| | `TCP 443` | Caddy | Three site blocks: `{$DOMAIN}` serves only the iOS mobileconfig downloads (`@prof`, everything else aborts); `{$ROOT_DOMAIN}` serves the public page (`import /etc/caddy/public-root.caddy`, its own ACME cert via default HTTP-01/TLS-ALPN-01 on :80/:443 like `{$DOMAIN}`'s — the wildcard is OVH DNS-01); `*.{$DOMAIN}` carries the DoH `/dns-query` route (GET/POST, 64 KB cap) — the profile URL is portless `https://<sni>/dns-query`, so every DoH client lands here — proxied pooled h2c to dnsdist `127.0.0.1:8053` with the client SNI in the `x-nxd-sni` header (production fix 2026-11-22; the URL later dropped `:8443`, and the public `:8443` listener was retired the same day). HTTP/3 (QUIC) for the pages (`protocols h1 h2 h3`, advertised with `alt-svc`). TLS 1.3 minimum and the key-exchange curve list are set once in the `(tls_hybrid)` snippet (`protocols tls1.3` + `curves x25519mlkem768 x25519 secp256r1`, roadmap 12 stages 5+6a; classical groups joined 2026-12-08 — the PQ group stays first) imported inside all three `tls {}` blocks; DoT `:853` still accepts classical groups until dnsdist ≥2.2. |
| | `TCP 853` | Caddy | DoT SNI passthrough (layer4). |
| | `UDP 51820` | WireGuard (PiVPN) | Administrative & mobile secure VPN tunnel. |
| **LAN / VPN Inbound** | `TCP 22` | OpenSSH | Limited to `192.168.0.0/24` & `10.233.34.0/24`. |
| | `TCP/UDP 53` | dnsdist | Direct DNS for local LAN (`192.168.0.99`) & VPN (`10.233.34.1`) devices — stage C1. |
| | `UDP 67,68` | router | DHCP lives on the router (pihole-FTL's DHCP ended with the C1 removal). |
| **Internal Loopback** (`127.0.0.1`) | `TCP 8053` | dnsdist | DoH h2c backend behind Caddy's `:443` `/dns-query` route (credential in `x-nxd-sni`, no PROXY header). |
| | `TCP 8853` | dnsdist | DoT backend (TLS terminated by dnsdist + PROXY v2, TLS 1.3 minimum via `minTLSVersion`). |
| | `TCP/UDP 53` | dnsdist | Plain-DNS listener for the host itself. |
| | `TCP/UDP 5335` | unbound | Recursive validating root resolver. |
| | `TCP 8080` | api | Loopback-only Fastify JSON API (`api.service` as `nxd-api`, §3.5) — `check`'s `Services` row covers it and `EXPECTED_LISTENING_PORTS` expects `tcp/8080`. |

## 3. Component Specifications

### 3.1. Caddy (Edge Reverse Proxy & Layer4 Router)
- **Binary**: Compiled via `xcaddy` with `ovh` (DNS-01 ACME) and `layer4` (TCP routing) plugins. On `apt-mark hold`. Maintenance: [`commands/system/update-caddy.ts`](../../../commands/system/update-caddy.ts).
- **Admin API**: Unix socket only at `/run/caddy/admin.sock` (the `caddy.service.d/admin.conf` RuntimeDirectory `/run/caddy` is mode 0700). TCP port 2019 disabled; not in expected listeners.
- **Egress**: Runs as the `caddy` user; ufw `owner-match` allows outbound TCP 443 (ACME + OVH DNS-01 API), TCP 80 (OCSP staple fetches — Let's Encrypt responders are HTTP-only) and UDP/TCP 53 (the DNS-01 propagation check queries the zone's authoritative nameservers directly); replies on service ports are accepted before the owner-match blocks, so `[CADDY-OUT]` now marks a genuine new egress attempt — reply/hairpin keepalive packets no longer log.
- **Port 443 (web + wildcard DoH — the profile URL is portless, so all DoH clients land here; production fix 2026-11-22)**:
  - Two top-level snippets share the repeated blocks: `(tls_hybrid)` (`protocols tls1.3` + `curves x25519mlkem768 x25519 secp256r1`, imported inside all three `tls {}` blocks — the wildcard block keeps its `dns ovh {...}` sub-block) and `(access_log)` (the masked-json access log, imported by `{$DOMAIN}` and `{$ROOT_DOMAIN}`; the wildcard site stays unlogged).
  - `{$DOMAIN}` serves iOS profiles directly matching `^/p-[0-9a-f]{16,32}/nxd_doh\.mobileconfig$` (both credential generations — 16-hex current and 32-hex F4-era paths) from `/srv/profile` (`Content-Type: application/x-apple-aspen-config`, `Cache-Control: no-store`, plus the same `header {}` security set `public-root.caddy` carries: `X-Robots-Tag`, `Strict-Transport-Security`, `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy`, `Content-Security-Policy`, `-Server` — conventions.md → Repo checklist). It no longer imports `public-root.caddy` — `@prof` is the only routed path.
  - Public page on `{$ROOT_DOMAIN}` (`https://nxd.fi`; only while `public-page on` — the site `import`s `/etc/caddy/public-root.caddy`, `server/caddy/public-root.caddy`): `/`, `/fonts/*` from `/srv/public-root`; `/stats.json` from `/run/nxd-public` (`Cache-Control: no-store`) when the file exists; profile download links on it are absolute `https://dns.nxd.fi/p-<hex>/nxd_doh.mobileconfig`. `www.nxd.fi` is not covered (no DNS record, no site — connections abort).
  - `FAIL_ACTION`: Immediate `abort` (connection dropped without headers/status). Also aborted: profile download paths with no file — and every other unmatched path on `{$DOMAIN}`, including the old `/dns-*` DoH URLs, which die here silently.
  - The `*.{$DOMAIN}` site (wildcard TLS via OVH DNS-01, same cert dnsdist syncs for DoT) routes only `/dns-query` — GET/POST, 64 KB `request_body` cap — to `reverse_proxy 127.0.0.1:8053` with `header_up X-NXD-SNI {http.request.tls.server_name}` and `transport http { versions h2c }`: pooled cleartext h2 on loopback, the client SNI copied into the per-request `x-nxd-sni` header so dnsdist reads the same credential — a per-connection credential (the retired `tls_server_name` passthrough) forced `keepalive off` and a fresh TLS dial per query, measured at ~100 ms on mini. Every other wildcard path aborts, and this site has no `log` block — DoH on `:443` produces no access-log lines.
  - DoH request limits (GET/POST-only, 64 KB body cap) are back on the `*.{$DOMAIN}` `/dns-query` route; the `dns` query-param filter stays in the apex log config but no DoH traffic reaches it (the wildcard site is unlogged).
- **Port 853 (DoT)**:
  - Layer4 TCP routing without TLS termination.
  - Inspects TLS ClientHello SNI; validates match against `*.dns.nxd.fi`.
  - Forwards raw stream to `127.0.0.1:8853` prepending PROXY Protocol v2.
  - `FAIL_ACTION`: Immediate connection drop.

### 3.2. dnsdist (Filter, Limiter & Router — stage C1)
- **Runtime**: Dedicated user `_dnsdist`. Blocked by ufw `owner-match` from initiating outbound WAN traffic — the single exception is `86.54.11.1` UDP+TCP 53, the DNS4EU fallback (roadmap 4c).
- **Listeners**: DoH `127.0.0.1:8053` (`addDOHLocal` — h2c on loopback only, the public `:8443` TLS listener retired; `/dns-query` path only, `keepIncomingHeaders=true` so the FFI can read `x-nxd-sni`, `enableProxyProtocol=false` because `127.0.0.1` is a PROXY source for DoT and Caddy sends no PROXY payload, `trustForwardedForHeader=true` so the client address for rules comes from `X-Forwarded-For`); DoT `127.0.0.1:8853` (`addTLSLocal`, PROXY v2 outside TLS — Caddy injects it — `minTLSVersion="tls1.3"`); plain DNS `127.0.0.1:53`/`192.168.0.99:53`/`10.233.34.1:53` (`enableProxyProtocol=false`). DoH has no HTTP/3 — TCP + h2 only (dnsdist 2.1's nghttp2 backend answers HTTP/1.1 with 505). One way in: the portless `https://<sni>/dns-query` → Caddy's `*.{$DOMAIN}` `/dns-query` route, pooled h2c to `127.0.0.1:8053` with the client SNI in `x-nxd-sni`, so the credential is unchanged; proxied traffic arrives from `127.0.0.1` with no PROXY header but with the real client IP in `X-Forwarded-For` (Caddy sets it, discarding client-sent values), so the `ip` rate bucket is per client, not shared.
- **Dynamic Config**: Three `newCDBKVStore`s on `/var/lib/nxd/bundle/current/{blocklist,users,config}.cdb` with `refreshDelay 0` — `maintenance()` polls `current/MANIFEST` once a second, `reload()`s all three on a version change and reports the loaded version to `/run/dnsdist/bundle.version` for `check`'s `Bundle` row — written only when all three reloads succeed, and `loadedVersion` moves on the same condition — a failed reload keeps the old marker, `check` warns `bundle` DRIFT and the reload is retried on the next 1 s tick.
- **Upstream**: two backends under `setServerPolicy(firstAvailable)` — unbound `127.0.0.1:5335` `order=1`, DNS4EU fallback `86.54.11.1` `order=2` (IPv4-only; health-checked every 10 s with `mustResolve`, `maxCheckFailures=2`, `rise=2`). Traffic goes to the lowest-order healthy backend: unbound while it answers, dns4eu only while unbound is down. No ECS injection anywhere (the profile is decided inside dnsdist since C1).
- **TCP Idle**: `setTCPRecvTimeout(30)` — a TCP/DoT connection may stay open 30 s between queries (dnsdist default 2 s; a paused phone no longer pays a new TCP + TLS handshake per query — dns-speed decision, option 2 step a). Applies to all TCP frontends (DoT `:8853`, DoH h2c `:8053`, plain `:53` TCP).
- **Pipeline Logic** (the rule chain in order):
  1. `MaxQPSIPRule` per-IP limit (`config.cdb` `ip`, 300 qps if unset, a stored `0` maps to a 1,000,000-qps cap — effectively off — read once at config load, so `rate-limit ip` keeps its restart semantics).
  2. Per-thread FFI: credential → `nxdk` tag — the `x-nxd-sni` header on DoH, the lowercased TLS SNI on DoT (proto 4|5; empty → `~` sentinel), nothing on plain `:53`.
  3. `BINDS` table: source-range rules fill `nxdk` with a `u/<acct>/<user>/<profile>` alias for credential-less plain-DNS arrivals — `127.0.0.0/8` + LAN `/24` → `u/nxd/markus/default`, the TV box `192.168.0.159/32` → `u/nxd/tv/default` (ordered before the /24), VPN `/24` → `u/nxd/markus/default`.
  4. `users.cdb` tag-keyed lookup → `nxdrec` (the binary v1 record); `blocklist.cdb` exact + nearest-ancestor lookups → `nxdbe`/`nxdbs`.
  5. Per-thread FFI decision (the `core/cdb/decide.ts` port): short/missing record → early `Refused` (unknown credential never reaches unbound); own allow > own deny > blocklist categories; kids SafeSearch name → `nxds`; else `nxdd` allow|block.
  6. `nxds` → `config.cdb` `safe/<target>` lookup → spoofed addresses (`DNSAction.Spoof`; a missing key forwards like the old `safe[target]` miss).
  7. Shared-Lua step: user + account token-bucket limits (the `acct/user/profile` key and `@<acct>` — the decision tags are `nxdu` = `acct/user`, `nxd` = `acct/user/profile` or `-` for stats-off, `nxdac` = the account), then allow / spoof-block (`0.0.0.0` A / `::` AAAA / NODATA other) — unknown token or limit → `Refused`.
- **Response path**: `LuaResponseAction` counts forwarded answers and uncloaks CNAME targets the same decision would block, rewriting the whole answer Pi-hole-NULL style (`forgeBlock`).
- **Threat side log**: a threat-category block (the request-path spoof or a response-path uncloak) appends `HH:MM:SS acct/user profile name` to `/var/lib/nxd-threats/<date>.log` unless the profile record's threat-log-off flag is set (90-day retention — KI-SERVER-04).
- **Maintenance()**: bundle watch + daily stats write (keep set = `config.cdb` `statkeys` — `_all` plus the stats-on `acct/user/profile` keys) + `ratelimit.stats` (10 s) + the debug-file sweep (`dbg/<acct>/<user>` expiries; `dbgSeen` covers stats-off users between restarts) + a `getServers()` state dump as `name=up|down` lines to `/run/dnsdist/upstream` (tmpfs; tmp+`os.rename` write on change only) for `check`'s `Resolver` row + the DoH usage dump (`last=` + `<minute-epoch>=<count>` buckets, pruned to 1440 min, tmp+`os.rename`) to `/run/dnsdist/doh` for `check`'s `DoH` row and `live`'s `DoH` ticks.
- **CDB test instance**: `server/dnsdist/test-cdb.conf` is a standalone loopback-only config (`127.0.0.1:39553`, run manually with `--supervised`, never deployed to `/etc/dnsdist`) that proves the `newCDBKVStore` behaviours the generator relies on — suffix first-match, explicit `reload()` of an older-mtime file, and bad-file handling. Its fixtures come from `commands/system/cdb-fixture.ts`.

### 3.3. Pi-hole FTL (removed at C2-3)
- **State**: removed from the code at C2-3 — the CDB bundle has owned the whole query path since C1, and the owner purges the packages on `mini` after deploy (`apt purge` + the `/etc/pihole`, `/opt/pihole`, `/var/www/html/admin` leftovers). Its DHCP server died with the C1 stop — the router hands out addresses.
- **Filtering Logic** (historical, pre-C1 — the shape dnsdist's `decide.ts` port follows): allow list (exact + regex) -> deny list (exact + regex) -> gravity -> else forward to unbound. RULE: allow always wins. CNAME deep inspection runs on the upstream answer: a CNAME target that is blocked blocks the whole reply.
- **Own Host Name**: `mini`, `pi.hole` and their `.lan` forms now answer `192.168.0.99` from unbound's `local-names.conf` (`local-zone`/`local-data` + `local-data-ptr`; `dns.reply.host.*` was Pi-hole's equivalent).
- **Block Response**: `0.0.0.0` (A) or `::` (AAAA) — dnsdist spoofs/forges the same shape (`core/checks/domain.ts` still recognises it).
- **Own Domains**: the store's `own_domains` table (written by `allow-domain`/`deny-domain`/`del-domain` and the delete lifecycles' in-transaction `deleteOwnDomainRows` drops, C2-1 store-only; `openStore` sweeps orphan rows on every open) is the only rule set — encoded into `users.cdb` records where the bundle decides.

### 3.4. unbound (Recursive Validating Resolver)
- **Interface**: `127.0.0.1:5335` exclusively.
- **Resolution**: Iterative root-to-authoritative traversal (no external third-party upstreams like Google/Cloudflare).
- **DNSSEC**: Strict validation. Invalid signatures return `SERVFAIL`.
- **Hardening Options**: `hide-identity: yes`, `hide-version: yes`, `qname-minimisation: yes`, `harden-below-nxdomain: yes` (`hardening.conf`), `use-caps-for-id: yes` (`resolver.conf` — 0x20 case randomization against off-path spoofing), `private-address` list including loopback `127.0.0.0/8` + `::1/128` (`resolver.conf` — strips answers pointing at local ranges, DNS-rebinding guard).
- **Threads**: `num-threads` is per-host in `/etc/unbound/unbound.conf.d/host-threads.conf` (the host's CPU count) — outside the repo and manifest; `resolver.conf` deliberately does not set it (it sorts last in the `*.conf` glob and would shadow the host file). A missing file → unbound default `1`.
- **Expired answers**: `serve-expired` + `serve-expired-client-timeout: 0` (`performance.conf`) — an expired answer is served at once and refreshed in the background; `0` pins the pre-1.23 default so a newer unbound adds no ~1.8 s wait (dns-speed decision 2026-11-24).
- **Caches & prefetch** (`performance.conf`): `msg-cache-size` 100m, `rrset-cache-size` 200m, `key-cache-size` 10m, `prefetch-key: yes`, `serve-expired-ttl: 86400`, `cache-min-ttl: 300`.

### 3.5. api (Account JSON API — roadmap item 7)
- **Runtime**: `api.service` — a Fastify app (`api/server/server.ts`), `Restart=always`, runs as the unprivileged `nxd-api` user/group, listens `127.0.0.1:8080` only (`api/server/config.ts`), all routes under the `/api` prefix (`api/routes/`).
- **Endpoints**: `GET /api/health` (`systemRoutes.ts`) plus the account reads in `userRoutes.ts` — `GET /api/accounts/:accountId`, `/api/accounts/:accountId/users`, `/api/accounts/:accountId/users/:userName`, `/api/accounts/:accountId/users/:userName/profiles/:profile`, `/api/accounts/:accountId/usage/:days`. Every route is a GET; Fastify schemas in `api/schemas/` validate the params.
- **Data path**: every account-read route calls `ctl()` (`api/server/ctl.ts`) → `sudo -n /usr/bin/node /opt/nxd/commands/api/api-ctl.ts <action> <args>` → one JSON line on stdout (`GET /api/health` answers `{ok:true}` directly, no `ctl()`). The sudoers rule `nxd-api ALL=(root) NOPASSWD: /usr/bin/node /opt/nxd/commands/api/api-ctl.ts *` (`server/system/sudoers-20-nxd-api`, KI-SERVER-03) is the only privilege boundary — `api-ctl`'s `allowedActions` whitelist and per-action arg validators decide what the API can read, and `getUsage` is capped at 90 days there. `NxdError` kinds map to HTTP statuses in `api/server/handlers.ts` (`not-found`→404, `invalid`/`usage`→400, `conflict`/`limit`→409, `unauthorized`→401, `forbidden`→403, `failed`→500); a non-zero `api-ctl` exit surfaces as `failed` unless stdout carried a propagated `{error:{kind,message}}`.
- **Exposure**: loopback only, no HTTP auth layer — the trust boundary is the host itself; nothing routes WAN traffic to `:8080`.

## 4. Query Lifecycle Sequence

```
Client (DoH :443 via Caddy — the portless profile URL, DoT :853 via Caddy, or plain :53 on LAN/VPN/loopback)
  │
  ├─ DoH :443 *.dns.nxd.fi        The profile URL is portless — every
  │   /dns-query                  DoH client dials :443; the credential
  │   └─> [Caddy :443] ──h2c───>  rides the x-nxd-sni request header
  │       (header_up X-NXD-SNI    on Caddy's pooled h2c hop to dnsdist
  │        = client SNI)          :8053 (no PROXY; client IP = X-Forwarded-For)
  ├─ DoT :853 ──> [Caddy :853 layer4] drop non-*.dns.nxd.fi SNI (abort),
  │              passthrough TLS + inject PROXY v2 ──> [dnsdist :8853]
  └─ plain :53 ────────────> [dnsdist :53] (LAN/VPN/loopback, source IP is real)
  │
  ▼ [dnsdist :8053 / :8853 / :53]
  ├─ IP rate limit (MaxQPSIPRule; config.cdb `ip`, 300 qps if unset)
  ├─ Credential → nxdk: x-nxd-sni header (DoH) / lowercased TLS SNI (DoT) /
  │   BINDS source range → u/<acct>/<user>/<profile> alias (plain :53)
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

- **LAN Clients (`192.168.0.0/24`)**: Query `192.168.0.99:53` — dnsdist's plain-DNS listener; the `BINDS` table maps the LAN range to `u/nxd/markus/default`, so LAN devices run the main profile's categories, own rules and stats.
  - A LAN device needing its own profile (e.g. the TV box): a narrower source range in `BINDS` — `192.168.0.159/32` → `u/nxd/tv/default`, ordered before the /24. RULE: a `u/<acct>/<user>/<profile>` alias bound in `dnsdist.conf` makes `del-profile`/`del-user` refuse the profile (`assertProfileUnbound`) — unbind in the conf first, or the device's DNS silently breaks.
- **WireGuard Clients (`10.233.34.0/24`)**: Query `10.233.34.1:53` over the tunnel; `BINDS` maps the range to `u/nxd/markus/default` like the LAN.
- **Loopback (`127.0.0.1`)**: Mini's own resolver queries `127.0.0.1:53`; `BINDS` maps `127.0.0.0/8` to `u/nxd/markus/default`. RULE: the plain `:53` frontends carry `enableProxyProtocol=false` — dnsdist 2.x enables PROXY parsing by default and `127.0.0.1` is a PROXY source for the DoH/DoT ACL, so direct loopback queries would be dropped as malformed PROXY headers.
- **Local names**: `mini`, `pi.hole`, `*.lan` and the `192.168.0.99` PTR are answered by unbound's `local-names.conf` (Pi-hole's `dns.reply.host` replacement since C1) — they resolve like any forwarded name.
- **Apple iOS Provisioning**: Request to `https://dns.nxd.fi/p-<hex>/nxd_doh.mobileconfig` served directly from `/srv/profile` by Caddy.

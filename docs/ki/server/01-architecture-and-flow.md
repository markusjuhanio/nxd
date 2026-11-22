---
id: KI-SERVER-01
domain: server
category: architecture
tags: [caddy, cdb, dnsdist, unbound, doh, dot, proxy-protocol]
related_files:
  - server/caddy/Caddyfile
  - server/dnsdist/dnsdist.conf
  - server/unbound/local-names.conf
  - server/unbound/pi-hole.conf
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
| | `TCP 443` | Caddy | iOS mobileconfig downloads, public page, static root, ACME; HTTP/3 (QUIC) for the pages (`protocols h1 h2 h3`, advertised with `alt-svc`). On `*.{$DOMAIN}` the DoH `/dns-query` route (GET/POST, 64 KB cap) — the profile URL is portless `https://<sni>/dns-query`, so every DoH client lands here — proxied h2 to dnsdist `:8443` (production fix 2026-11-22; the URL later dropped `:8443`). |
| | `TCP 8443` | dnsdist | DoH TLS termination (`/dns-query` only, synced wildcard cert, SNI credential — roadmap 4f). Canonical client path is Caddy `:443` → this listener; `:8443` stays public for clients using an explicit port (incl. profiles issued before the URL went portless). The `0.0.0.0` bind also answers loopback: the `check` DoH probe goes through `127.0.0.1:443` (Caddy's client path). |
| | `TCP 853` | Caddy | DoT SNI passthrough (layer4). |
| | `UDP 51820` | WireGuard (PiVPN) | Administrative & mobile secure VPN tunnel. |
| **LAN / VPN Inbound** | `TCP 22` | OpenSSH | Limited to `192.168.0.0/24` & `10.233.34.0/24`. |
| | `TCP/UDP 53` | dnsdist | Direct DNS for local LAN (`192.168.0.99`) & VPN (`10.233.34.1`) devices — stage C1. |
| | `UDP 67,68` | router | DHCP lives on the router (pihole-FTL's DHCP ended with the C1 removal). |
| **Internal Loopback** (`127.0.0.1`) | `TCP 8853` | dnsdist | DoT backend (TLS terminated by dnsdist + PROXY v2). |
| | `TCP/UDP 53` | dnsdist | Plain-DNS listener for the host itself. |
| | `TCP/UDP 5335` | unbound | Recursive validating root resolver. |

## 3. Component Specifications

### 3.1. Caddy (Edge Reverse Proxy & Layer4 Router)
- **Binary**: Compiled via `xcaddy` with `ovh` (DNS-01 ACME) and `layer4` (TCP routing) plugins. On `apt-mark hold`. Maintenance: [`commands/system/update-caddy.ts`](../../../commands/system/update-caddy.ts).
- **Admin API**: Unix socket only at `/run/caddy/admin.sock` (created by `caddy.service.d/admin.conf` with mode 0700). TCP port 2019 disabled; not in expected listeners.
- **Egress**: Runs as the `caddy` user; ufw `owner-match` allows outbound TCP 443 (ACME + OVH DNS-01 API) and TCP 80 (OCSP staple fetches — Let's Encrypt responders are HTTP-only); replies on service ports are accepted before the owner-match blocks, so `[CADDY-OUT]` now marks a genuine new egress attempt — reply/hairpin keepalive packets no longer log.
- **Port 443 (web + wildcard DoH — the profile URL is portless, so all DoH clients land here; production fix 2026-11-22)**:
  - Serves iOS profiles directly matching `^/p-[0-9a-f]+/nxd_doh\.mobileconfig$` from `/srv/profile` (`Content-Type: application/x-apple-aspen-config`, `Cache-Control: no-store`).
  - Public page (only while `public-page on`, `server/caddy/public-root.caddy`): `/`, `/fonts/*` from `/srv/public-root`; `/stats.json` from `/run/nxd-public` (`Cache-Control: no-store`) when the file exists.
  - `FAIL_ACTION`: Immediate `abort` (connection dropped without headers/status). Also aborted: profile download paths with no file — and every other unmatched path on `{$DOMAIN}`, including the old `/dns-*` DoH URLs, which die here silently.
  - The `*.{$DOMAIN}` site (wildcard TLS via OVH DNS-01, same cert dnsdist syncs) routes only `/dns-query` — GET/POST, 64 KB `request_body` cap — to `reverse_proxy https://127.0.0.1:8443` with `transport http { versions 2; tls_server_name {http.request.tls.server_name}; keepalive off }`: h2 only, client SNI passed as the upstream TLS server name so dnsdist reads the same credential; `keepalive off` forces a fresh upstream TLS dial per request — a pooled h2 connection would pin the first client's dial-time SNI as the credential for every later request on it. Every other wildcard path aborts, and this site has no `log` block — DoH on `:443` produces no access-log lines.
  - DoH request limits (GET/POST-only, 64 KB body cap) are back on the `*.{$DOMAIN}` `/dns-query` route; the `dns` query-param filter stays in the apex log config but no DoH traffic reaches it (the wildcard site is unlogged).
- **Port 853 (DoT)**:
  - Layer4 TCP routing without TLS termination.
  - Inspects TLS ClientHello SNI; validates match against `*.dns.nxd.fi`.
  - Forwards raw stream to `127.0.0.1:8853` prepending PROXY Protocol v2.
  - `FAIL_ACTION`: Immediate connection drop.

### 3.2. dnsdist (Filter, Limiter & Router — stage C1)
- **Runtime**: Dedicated user `_dnsdist`. Blocked by ufw `owner-match` from initiating outbound WAN traffic — the single exception is `86.54.11.1` UDP+TCP 53, the DNS4EU fallback (roadmap 4c).
- **Listeners**: DoH `0.0.0.0:8443` (`addDOHLocal` — TLS on the synced wildcard cert `/etc/dnsdist/tls/wildcard.{crt,key}`, `/dns-query` path only, `enableProxyProtocol=false` because `127.0.0.1` is a PROXY source for DoT and direct clients send no PROXY payload); DoT `127.0.0.1:8853` (`addTLSLocal`, PROXY v2 outside TLS — Caddy injects it); plain DNS `127.0.0.1:53`/`192.168.0.99:53`/`10.233.34.1:53` (`enableProxyProtocol=false`). DoH has no HTTP/3 — TCP + h2 only (dnsdist 2.1's nghttp2 backend answers HTTP/1.1 with 505). Two ways in: the canonical profile path — portless `https://<sni>/dns-query` → Caddy's `*.{$DOMAIN}` `/dns-query` route, h2 over TLS to `127.0.0.1:8443` with the client SNI as `tls_server_name`, so the credential is unchanged; proxied traffic arrives from `127.0.0.1` with no PROXY header (the pre-4f `:8053` hop's shape — DoH per-IP rate-limit aggregation is unchanged) — and direct `:8443` for explicit-port clients (real client IP).
- **Dynamic Config**: Three `newCDBKVStore`s on `/var/lib/nxd/bundle/current/{blocklist,users,config}.cdb` with `refreshDelay 0` — `maintenance()` polls `current/MANIFEST` once a second, `reload()`s all three on a version change and reports the loaded version to `/run/dnsdist/bundle.version` for `check`'s `Bundle` row.
- **Upstream**: two backends under `setServerPolicy(firstAvailable)` — unbound `127.0.0.1:5335` `order=1`, DNS4EU fallback `86.54.11.1` `order=2` (IPv4-only; health-checked every 10 s with `mustResolve`, `maxCheckFailures=2`, `rise=2`). Traffic goes to the lowest-order healthy backend: unbound while it answers, dns4eu only while unbound is down. No ECS injection anywhere (the profile is decided inside dnsdist since C1).
- **Pipeline Logic** (the rule chain in order):
  1. `MaxQPSIPRule` per-IP limit (`config.cdb` `ip`, 50 qps if unset — read once at config load, so `rate-limit ip` keeps its restart semantics).
  2. Per-thread FFI: credential → `nxdk` tag — lowercased TLS SNI on DoH and DoT (proto 4|5; empty → `~` sentinel), nothing on plain `:53`.
  3. `BINDS` table: source-range rules fill `nxdk` with a `u/<user>/<profile>` alias for credential-less plain-DNS arrivals — `127.0.0.0/8` + LAN `/24` → `u/nxd_markus/default`, the TV box `192.168.0.159/32` → `u/nxd_tv/default` (ordered before the /24), VPN `/24` → `u/nxd_markus/default`.
  4. `users.cdb` tag-keyed lookup → `nxdrec` (the binary v1 record); `blocklist.cdb` exact + nearest-ancestor lookups → `nxdbe`/`nxdbs`.
  5. Per-thread FFI decision (the `core/cdb/decide.ts` port): short/missing record → early `Refused` (unknown credential never reaches unbound); own allow > own deny > blocklist categories; kids SafeSearch name → `nxds`; else `nxdd` allow|block.
  6. `nxds` → `config.cdb` `safe/<target>` lookup → spoofed addresses (`DNSAction.Spoof`; a missing key forwards like the old `safe[target]` miss).
  7. Shared-Lua step: user + account token-bucket limits (record's `u/p` key and `@<acct>`), then allow / spoof-block (`0.0.0.0` A / `::` AAAA / NODATA other) — unknown token or limit → `Refused`.
- **Response path**: `LuaResponseAction` counts forwarded answers and uncloaks CNAME targets the same decision would block, rewriting the whole answer Pi-hole-NULL style (`forgeBlock`).
- **Maintenance()**: bundle watch + daily stats write (keep set = `config.cdb` `statkeys`) + `ratelimit.stats` (10 s) + the debug-file sweep (`dbg/<user>` expiries; `dbgSeen` covers stats-off users between restarts) + a `getServers()` state dump as `name=up|down` lines to `/run/dnsdist/upstream` (tmpfs; tmp+`os.rename` write on change only) for `check`'s `Resolver` row + the DoH usage dump (`last=` + `<minute-epoch>=<count>` buckets, pruned to 1440 min, tmp+`os.rename`) to `/run/dnsdist/doh` for `check`'s `DoH` row.
- **CDB test instance**: `server/dnsdist/test-cdb.conf` is a standalone loopback-only config (`127.0.0.1:39553`, run manually with `--supervised`, never deployed to `/etc/dnsdist`) that proves the `newCDBKVStore` behaviours the generator relies on — suffix first-match, explicit `reload()` of an older-mtime file, and bad-file handling. Its fixtures come from `commands/system/cdb-fixture.ts`.

### 3.3. Pi-hole FTL (removed at C2-3)
- **State**: removed from the code at C2-3 — the CDB bundle has owned the whole query path since C1, and the owner purges the packages on `mini` after deploy (`apt purge` + the `/etc/pihole`, `/opt/pihole`, `/var/www/html/admin` leftovers). Its DHCP server died with the C1 stop — the router hands out addresses.
- **Filtering Logic** (historical, pre-C1 — the shape dnsdist's `decide.ts` port follows): allow list (exact + regex) -> deny list (exact + regex) -> gravity -> else forward to unbound. RULE: allow always wins. CNAME deep inspection runs on the upstream answer: a CNAME target that is blocked blocks the whole reply.
- **Own Host Name**: `mini`, `pi.hole` and their `.lan` forms now answer `192.168.0.99` from unbound's `local-names.conf` (`local-zone`/`local-data` + `local-data-ptr`; `dns.reply.host.*` was Pi-hole's equivalent).
- **Block Response**: `0.0.0.0` (A) or `::` (AAAA) — dnsdist spoofs/forges the same shape (`core/checks/why.ts` still recognises it).
- **Own Domains**: the store's `own_domains` table (written by `allow-domain`/`deny-domain`/`del-domain` and the `… drop` cleanups in the delete lifecycles, C2-1 store-only) is the only rule set — encoded into `users.cdb` records where the bundle decides.

### 3.4. unbound (Recursive Validating Resolver)
- **Interface**: `127.0.0.1:5335` exclusively.
- **Resolution**: Iterative root-to-authoritative traversal (no external third-party upstreams like Google/Cloudflare).
- **DNSSEC**: Strict validation. Invalid signatures return `SERVFAIL`.
- **Hardening Options**: `hide-identity: yes`, `hide-version: yes`, `qname-minimisation: yes`, `harden-below-nxdomain: yes`.

## 4. Query Lifecycle Sequence

```
Client (DoH :443 via Caddy — the portless profile URL — or :8443 direct for explicit-port clients, DoT :853 via Caddy, or plain :53 on LAN/VPN/loopback)
  │
  ├─ DoH :8443 direct ──────────> [dnsdist] TLS terminates here on the wildcard
  │   (explicit port only,        cert (roadmap 4f — no PROXY header;
  │    real client IP)            credential = the TLS SNI, path
  ├─ DoH :443 *.dns.nxd.fi        /dns-query only). The profile URL is
  │   /dns-query                  portless — every DoH client dials :443;
  │   └─> [Caddy :443] ──h2+TLS─> Caddy proxies /dns-query to dnsdist
  │       (tls_server_name =      :8443 with the client SNI passed through
  │        client SNI)            as the upstream TLS server name
  ├─ DoT :853 ──> [Caddy :853 layer4] drop non-*.dns.nxd.fi SNI (abort),
  │              passthrough TLS + inject PROXY v2 ──> [dnsdist :8853]
  └─ plain :53 ────────────> [dnsdist :53] (LAN/VPN/loopback, source IP is real)
  │
  ▼ [dnsdist :8443 / :8853 / :53]
  ├─ IP rate limit (MaxQPSIPRule; config.cdb `ip`, 50 qps if unset)
  ├─ Credential → nxdk: lowercased TLS SNI (DoH + DoT) /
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

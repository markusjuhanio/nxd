# Client inventory — DoH/DoT compatibility matrix

Roadmap 12 stage 4. Snapshot date: 2026-12-05. Re-check before stage 6 enforcement — OS versions drift.

## Support by client platform

Vendor-documented minimum versions. What a client actually negotiates is proven only at stage 6 enforcement.

| Platform | TLS 1.3 since | X25519MLKEM768 since | Source |
|---|---|---|---|
| iOS / iPadOS (system TLS; `.mobileconfig` DNS profiles) | 12.2 | 26 (on by default) | support.apple.com/en-us/122756, Apple TLS security guide |
| macOS (system TLS) | supported (first version not cited by Apple) | 26 (Tahoe) | same Apple docs |
| Android Private DNS (DoT, BoringSSL in DnsResolver) | Android 10 | **unverified** — no public confirmation; Conscrypt keeps it off by default even on the newest beta | android.googlesource.com DnsResolver, issuetracker 543499043 |
| Chrome / Chromium | 70 | 131 | security.googleblog.com (Kyber→ML-KEM post) |
| Firefox | 63 | 132 (desktop); 145 Android | bugzilla 1918484/1919097, Mozilla PQ blog |
| Safari | follows OS | follows OS (needs iOS/macOS 26) | Apple docs |
| curl / OpenSSL clients | OpenSSL 1.1.1 | OpenSSL 3.5.0 | openssl.org 3.5 release notes |
| systemd-resolved DoT | GnuTLS 3.6 / OpenSSL build | conditional compile-time support — typically absent | gnutls NEWS, systemd PR 36937 |

## Devices in use

Owner-supplied device list, cross-checked against `usage 30` on 2026-12-05.

| Profile | Device | OS + version | TLS 1.3 | X25519MLKEM768 | Verdict |
|---|---|---|---|---|---|
| nxd/markus/default | iPhone 13 Mini | iOS 27.2.1 | yes | yes | supported |
| nxd/markus/default | MacBook Pro 14" (M2) | macOS 27.2.1 | yes | yes | supported |
| nxd/minna/default | iPhone 16 Pro | iOS 27.2.1 | yes | yes | supported |

Not in use (skipped by owner): `nxd/ilse/default` (3 queries/30d), `t3st/public/*` (test profiles).

Activity (`usage 30`): markus 342,645 · minna 84,523 · tv 21,270 · public/kids 9,308 · ilse 3 — shows which profiles carry traffic. The counts cannot confirm the device list is complete: plain-DNS LAN/VPN devices fold into `nxd/markus/default` and `nxd/tv/default` too, so a hidden LAN client or a missing DoH device would produce the same counts. Completeness rests on the owner-supplied device list.

## Cannot be inventoried

`nxd/public/*` profiles are public demo endpoints — arbitrary internet clients, unknowable. Stage 6 decision 2026-12-05: the owner accepted the demo-client risk (the service is home-use only). Updated 2026-12: `:443` key exchange is no longer hybrid-only — Caddy now offers `x25519mlkem768 x25519 secp256r1`, so older TLS 1.3 clients connect on a classical group while PQ stays first for clients that support it. TLS 1.3 is still required on `:443`; the DoT `:853` half still waits for dnsdist ≥2.2.0 (`ecdheCurves` — stable repo maxes at 2.1.4).

## Plain-DNS clients — no TLS involved

`BINDS` (`server/dnsdist/dnsdist.conf`): loopback `127.0.0.0/8`, LAN `192.168.0.0/24` and VPN `10.233.34.0/24` → `u/nxd/markus/default`; TV box `192.168.0.159/32` → `u/nxd/tv/default` (Samsung TV over a Google TV box). These use plain `:53` DNS — stages 5–6 cannot affect them.

## Server TLS libraries (for stage-6 planning)

Recorded on mini 2026-12-05: OpenSSL 3.5.10 · Caddy 2.11.9 · dnsdist 2.1.4. OpenSSL ≥3.5 supports X25519MLKEM768; whether Caddy's and dnsdist's builds expose group restriction is a stage-6 check.

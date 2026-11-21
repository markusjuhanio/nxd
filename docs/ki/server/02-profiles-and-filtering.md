---
id: KI-SERVER-02
domain: server
category: data-model
tags: [profiles, users, accounts, ecs, blocklists, safesearch]
related_files:
  - commands/users/add-account.ts
  - core/accounts/lifecycle.ts
  - commands/users/add-user.ts
  - core/users/lifecycle.ts
  - commands/users/add-profile.ts
  - core/profiles/lifecycle.ts
  - commands/users/del-profile.ts
  - commands/users/del-user.ts
  - commands/users/rotate-doh-path.ts
  - commands/users/rotate-dot-name.ts
  - commands/users/rotate-download-path.ts
  - commands/system/safesearch-update.ts
  - core/system/safesearch-update.ts
  - core/users/own-domains.ts
  - commands/users/allow-domain.ts
  - commands/users/deny-domain.ts
  - commands/users/del-domain.ts
  - commands/users/del-account.ts
  - commands/users/show-domains.ts
  - commands/system/data-import.ts
  - core/store/db.ts
---

# Data Model, Profiles & Filtering Mechanics

Hierarchical entity schema: **Account -> User -> Profile**. Filtering logic maps at Profile level; rate quotas map across User and Account tiers.

## 1. Entity Model Hierarchy

| Tier | Format & Rules | Default Quotas | Storage Path |
| --- | --- | --- | --- |
| **Account** | Alphanumeric string without underscores (e.g. `a3f9c1`). Billing/household container. | 5 users, 20 profiles, 150 qps aggregate pool. | `accounts` table in `/var/lib/nxd/data.sqlite` (since roadmap 2 b2-2; `data/accounts.lua` retired) |
| **User** | `<account>_<name>` (underscore is strict reserved system delimiter). | 50 qps per individual profile (`nxd_public` higher: all public users share each profile; the cap isolates public load from private profiles). | `users` table in `/var/lib/nxd/data.sqlite` (since roadmap 2 b2-3; `data/users.lua` generated), `data/limits.lua` |
| **Profile** | Policy name attached to User (`default`, `ads`, `security`, `kids`, `none`). | Inherits user profile QPS & account pool QPS. | `profiles` table in `/var/lib/nxd/data.sqlite` (since roadmap 2 b2-3; `data/users.lua` generated) |

Storage note (roadmap item 2 tasks a + b2-1/b2-2/b2-3/b2-4, 2026-11-19/20): the business data lives in the root-only SQLite store `/var/lib/nxd/data.sqlite` (`core/store/`); `data-import` imports the three remaining Lua data files (`users.lua`, `limits.lua`, `debug.lua`) and `users.lua`, `limits.lua` and `debug.lua` are regenerated from the store for dnsdist. Since b2-1 the `limits` table is authoritative (`rate-limit`/`applyLimit` writes the database and republishes only `limits.lua`); since b2-2 the `accounts` table is authoritative too — `accounts.lua` is retired, `data-import` never re-imports it and preserves store rows, and the account commands write through the same transaction + audit + publish path; since b2-3 the `users`/`profiles` tables are authoritative — every profile write (`add-profile`, `del-profile`, the three `rotate-*`, `set-stats`, and `del-user`'s per-profile deletes) is one transaction republishing only `users.lua` with a `data.log` audit line, and `users.lua`'s users/profiles-domain readers moved to the store in b3-1 (the remaining row readers in b3-2, and the last — `check`/`details`/`live` — in b3-3: they scan the store's rendered text, the files are dnsdist-only input verified by `check`'s `lua-drift`); since b2-4 the `debug_expiries` table is authoritative too — `debug-user` is one transaction republishing only `debug.lua` with a `data.log` audit line, and `debug-log`/`getDebugState` read the store since b3-2. rate-limit read mode reads the `limits` table since b3-1. `safesearch.lua` is cron-generated and stays outside the store.

### Invariants & Validation Constraints
- `DELIMITER_RULE`: Underscores (`_`) are strictly reserved as system delimiters between account and user identifiers. Account names and user names must NEVER contain underscores.
- `NAME_VALIDATION`: Account ids restricted to `^[a-z][a-z0-9]{1,15}$`, user names to `^[a-z][a-z0-9]{0,15}$` (both letter start, no `_`); full user ids `[a-z0-9_]+`, other names `[a-z0-9]+`. Enforced via `validAccountId`/`validUserName`/`validUserId`/`validName` in `core/pure/validate.ts` (`add-account`, `add-user`, `add-profile`, `del-profile`, `rotate-doh-path`, `del-account`) to prevent injection attacks.
- `CLI_RESOLUTION`: CLI commands accept short names (e.g., `liisa`) only if unambiguous across accounts — `del-user` included (shared `resolveUser`, `core/users/users.ts`).
- `PROVISION_RULE`: `add-user` automatically generates `default` profile. Additional profiles (`ads`, `security`, `kids`, `none`) require explicit `add-profile`.
- `DELETION_GUARDS`: Cannot delete an account containing users. A user's final remaining profile CAN be deleted (`del-profile` has no last-profile check — `core/profiles/lifecycle.ts`); `del-user` then reports `user not found`. Profiles serving LAN devices through a `dnsdist.conf` `BINDS` entry must not be deleted — `del-profile`/`del-user` refuse a profile whose `u/<user>/<profile>` alias the deployed conf binds (`checkProfileBind`, stage C1 — replaces the Pi-hole MAC-client guard).
- `DEMO_ACCOUNT`: Special user `nxd_public` under account `nxd` owns public-facing demo endpoints.

## 2. Profile Artifacts & Synthetic ECS Addressing

| Artifact | Syntax / Format | Scope / Function |
| --- | --- | --- |
| **DoH Path** | `/dns-<16 hex>` | URL secret for iOS, browsers, desktop DoH. |
| **DoT Hostname** | `<16 hex>.dns.nxd.fi` | FQDN for Android "Private DNS". |
| **Mobileconfig URL** | `/p-<16 hex>/nxd_doh.mobileconfig` | Download URL for iOS mobile config profile. |
| **`u/` alias** | `u/<user>/<profile>` | users.cdb lookup key for the plain-DNS binds (stage C1) — `dnsdist.conf` `BINDS` maps a source range to the alias. |
| **Virtual ECS Address** | `10.X.Y.Z` (historical) | Synthetic loopback client IP dnsdist used to inject into EDNS Option 8 — gone since C1 (the profile is decided inside dnsdist); the octet still encodes `profileNo` in users.cdb records. |
| **Pi-hole Client** | Entry in `gravity.db` (historical) | Bound the ECS IP to group/telemetry pre-C1; the rows still exist while Pi-hole is stopped. |
| **iOS Profile UUID** | `data/profiles/<user>-<profile>.uuid` | Stable UUID ensuring device profile overwrites. |
| **PayloadScope** | `System` (macOS 26+) | Required for macOS 26+ to accept DNS profiles; enforces system-wide DNS settings. |
| **AllowFailover** | `kids` key left out, others true (in `DNSSettings`) | iOS/macOS 26+: when the server is unreachable the device may use the network's DNS (no filtering). Off for kids: the key is omitted, because an explicit `false` showed "yes" in iOS 26 settings while a missing key showed "no" (checked on a device 2026-11-06). Older versions ignore it; takes effect on reinstall (`commands/users/update-profile.ts`). |

### Entropy & Profile Numbering (`10.X.Y.Z` octets — historical ECS, live `profileNo`)
- **Token Entropy**: Generated via `node:crypto.randomBytes` (8 bytes = 16 lowercase hex chars, $2^{64}$ permutations). Brute-force thwarted by Caddy immediate `abort` and ufw rate limiting.
- **Octet Scheme** — pre-C1 it was the injected ECS address; since C1 nothing travels on the wire but the fourth octet survives inside users.cdb as `profileNo`:
  - `X`: User cluster octet (`200` to `232`).
  - `Y`: User index octet (`1` to `254`).
  - `Z`: Profile index octet (`1` to `254`) — the `profileNo`.
  - **Capacity**: ~8,000 distinct users ($33 \times 254$), each supporting up to 254 profiles.
  - **Subnet Collision Guard**: WireGuard uses `10.233.34.0/24` (disjoint from user space).

## 3. Filtering Policies & Category Sets

| Profile Name | Pi-hole Group (historical) | Category Set (`PROFILE_CATEGORY_SETS`) | Filtering Scope |
| --- | --- | --- | --- |
| `default` | `Default` (ID 0) | `ads`, `threat` | Ads, telemetry, tracking, aggressive popups, malware, phishing. (LAN baseline). |
| `ads` | `ads` | `ads` | Commercial advertisements, behavioural trackers, analytics telemetry. |
| `security` | `security` | `dyndns`, `threat` | Malware distribution, C2 domains, active phishing, fraudulent shops, dynamic-DNS abuse. |
| `kids` | `kids` | all eight | All `default` protections + adult/NSFW, gambling, piracy, VPN/proxy bypasses, SafeSearch enforcement, iCloud Private Relay (`mask.icloud.com`, `mask-h2.icloud.com`). |
| `none` | `none` | — (empty) | Clean resolver bypass; no blocklists applied (diagnostics/raw access). |

The name is free-form (`validName`): `add-profile` maps any name outside the five above to group `none` — an unfiltered profile (`core/profiles/lifecycle.ts`). Since C1 the bundle decides: the Pi-hole group column is what the same set used to map to (kept for rollback).

## 4. Blocklist Feed Matrix

Synchronization via cron: `lists-update` downloads the urls to `/var/lib/nxd/lists/` four times daily at 05:50, 11:50, 17:50 and 23:50 (`/etc/cron.d/nxd`) and rebuilds `blocklist.cdb`; Pi-hole's own `pihole -g` sync is gone since C1 (it would only fail against a stopped FTL — a rollback re-deploys the line).

| Feed Name | Target Category | `lists` category | Groups Assigned | License |
| --- | --- | --- | --- | --- |
| **Hagezi PRO** | Ads, trackers, metrics | `ads` | `Default`, `ads`, `kids` | GPLv3 |
| **OISD Big** | Ad & tracking redundancy | `ads` | `Default`, `ads`, `kids` | GPLv3 |
| **Hagezi Pop-Up Ads** | Aggressive popup vectors | `ads` | `Default`, `ads`, `kids` | GPLv3 |
| **Hagezi TIF** | Threat Intelligence (Malware/Phishing)| `threat` | `Default`, `security`, `kids` | GPLv3 |
| **Hagezi Fake** | Fraudulent ecommerce & scams | `threat` | `Default`, `security`, `kids` | GPLv3 |
| **xRuffKez CTI** | Threat intel: phishing, malware, scams (DNSBunker CTI, refreshed several times daily) | `threat` | `Default`, `security`, `kids` | GPLv2 |
| **Hagezi DynDNS** | Dynamic DNS services abused for phishing | `dyndns` | `security`, `kids` | GPLv3 |
| **Hagezi NSFW** | Adult / pornographic content | `adult` | `kids` | GPLv3 |
| **Hagezi Gambling** | Online gambling / casinos | `gambling` | `kids` | GPLv3 |
| **Hagezi nosafesearch**| Engines lacking SafeSearch controls | `nosafesearch` | `kids` | GPLv3 |
| **Hagezi DoH/VPN Bypass**| Public DoH, VPN, Tor exit nodes | `bypass` | `kids` | GPLv3 |
| **Hagezi Anti Piracy** | Piracy sites and services | `piracy` | `kids` | GPLv3 |
| **fi-ads** (local `file://`) | Finnish ad/tracking servers the other lists miss (repo `server/lists/`) | `ads` | `Default`, `ads`, `kids` | own |
| **fi-scam** (local `file://`) | Scam/phishing sites targeting Finns (repo `server/lists/`) | `threat` | `Default`, `security`, `kids` | own |
| **fi-kids** (local `file://`) | Finnish adult/dating sites the other lists miss + iCloud Private Relay protection (repo `server/lists/`) | `adult` | `kids` | own |

Commercial use (checked 2026-11-07 from each repo's LICENSE, the OISD list header and abuse.ch terms; xRuffKez CTI checked 2026-11-08 from its README, SPDX `GPL-2.0-only`): Hagezi and OISD GPL-3.0, CTI GPL-2.0: allowed (GPL duties apply only when redistributing the lists). URLhaus removed 2026-11-07 (abuse.ch terms restrict for-profit use; ~1,900 names, 57% already in Hagezi TIF/Fake, plus 16,000 IPs that DNS cannot block). INVARIANT: a new list needs a license that allows paid use.

### Resolution Hierarchy in dnsdist (stage C1 — the `decide.ts` port)
```
Query -> [1. Own allow rules (Match -> ALLOW)]
      -> [2. Own deny rules (Match -> 0.0.0.0)]
      -> [3. Blocklist categories ∩ profile set (Match -> 0.0.0.0)]
      -> [4. CNAME Uncloaking Target on the response (Blocked -> 0.0.0.0)]
      -> [5. Clean Pass -> unbound :5335]
```
- **Syntax Rules**: Adblock syntax `||example.com^` matches apex and all subdomains; hosts-file syntax `0.0.0.0 example.com` matches exact FQDN only.

### Own Domains (service, account, user, profile)
- Commands: `allow-domain`, `deny-domain`, `del-domain`, `show-domains`; target `<user> <profile>` | `<user> all` | `@<account>` | `service`. `example.com` = `kind='exact'`, `*.example.com` = `kind='regex'` (`(\.|^)example\.com$` semantics). Max 200 rules per level target — `service`/`profile` count allow+deny together, `user`/`account` count per action (the old `ua_/ud_`, `aa_/ad_` group split). Reserved names: profile `all` (`add-profile` refuses it), user name `service` (`add-user` refuses it; `add-profile`'s new-user branch refuses `*_service` ids) — the `service` literal resolves before any user lookup, so it would shadow a `*_service` user's short name via `resolveUser`'s suffix rule. `show-domains <user>` (no profile) lists every level affecting the user: user, each profile, account — `service` is its own target, not a section.
- Levels & reach (what `usersCdbEntries`' `ruleApplies` encodes, the Pi-hole group's replacement): `service` (`target=''`) hits every profile — the flattened admin rules live here; `account`/`user` denies hit every profile of the target, their allows only `default`/`ads` profiles (the `aa_`/`ua_` link set); `profile` hits its own. Allow beats deny on name+kind regardless of level; `*.` wildcard rows carry the `below` flag. SafeSearch is not bypassed by an allow (dnsdist decides it before the own-rule check).
- Storage (store-only since C2-1): every write is `core/users/own-domains.ts` over the `own_domains` table through `writeStore` (`files: []` — no generated file; `users.cdb` re-embeds on the same commit, ~1 s later via the bundle watcher). CLI rows carry `comment='own'`; `del-domain` removes both actions of the name+kind and reports `not-found` when absent; `del-profile`/`del-user`/`del-account` drop their level's rows via `ownStoreDrop` (unconditional — no group-existence gate), audit `own-domain drop <level> <target>`; the domain commands audit `own-domain allow|deny|del <level> <target> <name>`. `show-domains`/`del-domain` read the store and degrade to empty/`not-found` when it is missing.
- `service` rules are deny-only: `allow-domain service` refuses `invalid` — a service-wide allow would bypass threat blocking on every profile and was never an own-command capability.
- The `lists` table (roadmap 2b A3) is the blocklist set the live dnsdist path decides from since C1. `lists-update` (cron 4×/day at :50) syncs the table to the repo catalog `LIST_SOURCES` (`core/lists/sources.ts` — url → one of eight categories — `ctx.listSources` override for tests) first: missing urls are added, urls that left the catalog are removed, categories update without resetting fetch status. It then downloads each url to `/var/lib/nxd/lists/<sha256(url)[:16]>.txt` — `file://` urls read the deployed copies under `/opt/nxd/dns/lists/` only — and keeps the last good file on a fetch error, a fetched list with zero name-shaped lines (an empty `file://` list is legitimate — the repo owns it) or a >50 % shrink (`last_error`); `check`'s `Lists` row shows ` · fetch ok/total`. A new blocklist goes into `LIST_SOURCES` and the next `lists-update` picks it up — no import step.
- CDB content model (roadmap 2b A4 build, A5 readers, C1 live — dnsdist decides from the bundle since stage C1): `blocklist.cdb` keys are DNS wire-format names (`core/cdb/names.ts` `wireName`), values two-byte category masks (`core/cdb/records.ts`); an adblock `||name^` line marks the name and every descendant (the mask is propagated to listed descendants so dnsdist's most-specific-name walk still hits the nearest listed ancestor's mask), hosts `ip name`/bare names are exact, `@@` exceptions and unparseable lines are skipped and counted, and masks merge bitwise across lists — deterministic reverse-domain order. `users.cdb` keys are each profile's DoH path, DoT SNI and the `u/<user>/<profile>` alias the plain-DNS `BINDS` resolve through (a collision keeps the first record), values version-1 records: the profile's category mask via `PROFILE_CATEGORY_SETS` — `default` → `ads`+`threat`, `ads` → `ads` only, `security` → `dyndns`+`threat`, `kids` → all eight, `none`/other → empty (the same matrix §4's group assignment encodes; `ads` carries no threat lists — owner call 2026-11-21, matching the Pi-hole `ads` group) — plus stats-off flag, profile number from the ECS fourth octet, debug expiry, user/account qps and the profile's merged own rules (service rows → every profile; account/user denies → every profile; account/user allows → `default`/`ads` only — same split as the Pi-hole `aa_`/`ua_` groups; allow beats deny on name+kind; `*.` wildcard rows carry the `below` flag). `config.cdb` (C1) carries `ip` (the `_ip` limit), `safe/<target>` (SafeSearch addresses), `dbg/<user>` (debug expiries) and `statkeys` (the stats keep-set) — `core/system/bundle-build.ts` `configCdbEntries`. `why`/`inspect` read the files through `currentCdb` + `core/cdb/decide.ts` — the same semantics dnsdist's Lua decision port runs; the domain decision is own allow → own deny → profile-relevant blocklist categories → allowed, blocklist hit = exact name first then proper ancestors.
- Admin rules (made in the Pi-hole UI, comment ≠ `own`) live on as `own_domains` `service` rows — the A2 import flattened each rule with a non-own group link into one `service` row keeping the written comment as its reason; since C2-1 they are managed by the `service` target (deny-only). RULE: every service rule has a comment stating its reason.
- Allow beats deny regardless of group or level (an account deny does not block a name a user or profile allowed) — the rule `decide.ts` and dnsdist's decision port enforce since C1 (historically Pi-hole's group ordering did it).

## 5. Kids SafeSearch Engine Spoofing

Implemented inside **dnsdist** via `DNSAction.Spoof` to eliminate forwarding latency and bypass CNAME-blind clients. Since C1 the addresses come from `config.cdb`'s `safe/<target>` keys (built from `data/safesearch.lua`, kept for rollback) and unbound is bypassed for the matched names.

| Target Engine / Scope | Canonical Target | Synthesized Spoof Action |
| --- | --- | --- |
| Google (`google.*`, `www.google.*`) | `forcesafesearch.google.com` | Resolved A/AAAA destination IPs |
| Bing (`www.bing.com`) | `strict.bing.com` | Resolved A/AAAA destination IPs |
| DuckDuckGo (`duckduckgo.com`) | `safe.duckduckgo.com` | Resolved A/AAAA destination IPs |
| YouTube (`www`, `m`, `youtubei-api`, `nocookie`) | `restrict.youtube.com` | Resolved A/AAAA destination IPs |

- **Updater Daemon**: [`commands/system/safesearch-update.ts`](../../../commands/system/safesearch-update.ts) runs hourly at `:17` via cron. Queries local unbound instance for target A/AAAA IPs and writes atomically to `data/safesearch.lua` (addresses sorted; the file is replaced only when they change, so `file-check` stays quiet); since C1 a changed file also republishes `config.cdb`. Retains existing records if upstream resolution fails.

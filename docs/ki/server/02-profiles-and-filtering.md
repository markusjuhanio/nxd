---
id: KI-SERVER-02
domain: server
category: data-model
tags: [profiles, users, accounts, blocklists, safesearch]
related_files:
  - commands/users/add-account.ts
  - core/accounts/lifecycle.ts
  - commands/users/add-user.ts
  - core/users/lifecycle.ts
  - commands/users/add-profile.ts
  - core/profiles/lifecycle.ts
  - commands/users/del-profile.ts
  - commands/users/del-user.ts
  - commands/users/rotate-sni.ts
  - commands/users/rotate-download-path.ts
  - commands/system/safesearch-update.ts
  - core/system/safesearch.ts
  - core/users/own-domains.ts
  - commands/users/allow-domain.ts
  - commands/users/deny-domain.ts
  - commands/users/del-domain.ts
  - commands/users/del-account.ts
  - commands/users/show-domains.ts
  - core/store/db.ts
  - core/store/entities.ts
  - core/store/catalog.ts
---

# Data Model, Profiles & Filtering Mechanics

Hierarchical entity schema: **Account -> User -> Profile**. Filtering logic maps at Profile level; rate quotas map across User and Account tiers.

## 1. Entity Model Hierarchy

| Tier | Format & Rules | Default Quotas | Storage Path |
| --- | --- | --- | --- |
| **Account** | Alphanumeric string without underscores (e.g. `a3f9c1`). Billing/household container. | 5 users, 20 profiles, 150 qps aggregate pool. | `accounts` table in `/var/lib/nxd/data.sqlite` (since roadmap 2 b2-2; `data/accounts.lua` retired) |
| **User** | the `(account, name)` pair — there is no joined id; flat keys use the `acct/user` slash form. | 50 qps per individual profile (the `(nxd, public)` user higher: all public users share each profile; the cap isolates public load from private profiles). | `users` table in `/var/lib/nxd/data.sqlite` (since roadmap 2 b2-3; `data/users.lua` deleted C2-2), `limits` table |
| **Profile** | Policy name attached to User (`default`, `ads`, `threat`, `kids`, `none`). | Inherits user profile QPS & account pool QPS. | `profiles` table in `/var/lib/nxd/data.sqlite` (since roadmap 2 b2-3; `data/users.lua` deleted C2-2) |

Storage note (roadmap item 2, 2026-11): the business data lives in the root-only SQLite store `/var/lib/nxd/data.sqlite` (`core/store/`) — `limits` authoritative since b2-1, `accounts` since b2-2 (`accounts.lua` retired), `users`/`profiles` since b2-3, `debug_expiries` since b2-4, `own_domains`/`lists` since A2/A3. C2-2 deleted the generated `.lua` pipeline (`users.lua`, `limits.lua`, `debug.lua`), the `data-import` command and the write path's `files` option: every store write commits in one transaction with a `data.log` audit line and republishes `users.cdb`+`config.cdb`. Roadmap 4d D2 moved the SafeSearch addresses into the `safesearch` table too — `safesearch.lua` was the last generated `.lua` data file and is gone.

### Invariants & Validation Constraints
- `USER_PAIR_RULE`: A user is always the `(account, name)` pair — the composite `account_name` id is gone. Flat keys that cannot be relational use the slash form: user key `acct/user`, profile key `acct/user/profile` (the legacy `acct_user` underscore form is read only by the stats/threat readers inside the 90-day retention window). Account names and user names must NEVER contain underscores.
- `NAME_VALIDATION`: Account ids restricted to `^[a-z][a-z0-9]{1,15}$`, user names to `^[a-z][a-z0-9]{0,15}$` (both letter start, no `_`); other names `[a-z0-9]+`. Enforced via `isValidAccountId`/`isValidUserName`/`isValidName` in `core/pure/validate.ts` (`add-account`, `add-user`, `add-profile`, `del-profile`, `del-account`) to prevent injection attacks.
- `CLI_ARGS`: CLI commands take the pair as two arguments — user commands `<account> <user>`, profile commands `<account> <user> <profile>`; there is no short-name resolution (`requireUser`, `core/users/users.ts`).
- `PROVISION_RULE`: `add-user` automatically generates `default` and `none` (unfiltered) profiles. Additional profiles (`ads`, `threat`, `kids`) require explicit `add-profile`.
- `DELETION_GUARDS`: Cannot delete an account containing users. A user's final remaining profile CAN be deleted (`del-profile` has no last-profile check — `core/profiles/lifecycle.ts`); `del-user` then reports `user not found`. Profiles serving LAN devices through a `dnsdist.conf` `BINDS` entry must not be deleted — `del-profile`/`del-user` refuse a profile whose `u/<acct>/<user>/<profile>` alias the deployed conf binds (`assertProfileUnbound`, stage C1 — replaces the Pi-hole MAC-client guard).
- `DEMO_ACCOUNT`: Special user `public` under account `nxd` owns public-facing demo endpoints.

## 2. Profile Artifacts (synthetic ECS addressing deleted C2-2)

| Artifact | Syntax / Format | Scope / Function |
| --- | --- | --- |
| **DoH URL** | `https://<16 hex>.dns.nxd.fi/dns-query` | DoH endpoint for iOS, browsers, desktop — the SNI name doubles as the credential (roadmap 4f; the shape is defined once in `core/pure/doh.ts`). Portless → every client dials `:443`; Caddy's wildcard `/dns-query` route proxies pooled h2c to dnsdist `127.0.0.1:8053` with the SNI in `x-nxd-sni` and the client IP in `X-Forwarded-For` (`KI-SERVER-01` §3.1). The public dnsdist `:8443` listener is retired. |
| **DoT Hostname** | `<16 hex>.dns.nxd.fi` | FQDN for Android "Private DNS" — the same SNI is the DoH credential. |
| **Mobileconfig URL** | `/p-<16 hex>/nxd_doh.mobileconfig` | Download URL for iOS mobile config profile (still served by Caddy on :443). |
| **`u/` alias** | `u/<acct>/<user>/<profile>` | users.cdb lookup key for the plain-DNS binds (stage C1) — `dnsdist.conf` `BINDS` maps a source range to the alias. |
| **Virtual ECS Address** | `10.X.Y.Z` (historical, deleted C2-2) | Synthetic loopback client IP dnsdist used to inject into EDNS Option 8 — wire injection ended at C1; the addressing scheme left with C2-2. |
| **Pi-hole Client** | Entry in `gravity.db` (removed with Pi-hole at C2-3) | Bound the ECS IP to group/telemetry pre-C1; the rows went away with the uninstall. |
| **iOS Profile UUID** | `data/profiles/<acct>-<user>-<profile>.uuid` (PayloadIdentifier `fi.nxd.dns.<acct>.<user>.<profile>`) | Stable UUID ensuring device profile overwrites. |
| **PayloadScope** | `System` (macOS 26+) | Required for macOS 26+ to accept DNS profiles; enforces system-wide DNS settings. |
| **AllowFailover** | `kids` key left out, others true (in `DNSSettings`) | iOS/macOS 26+: when the server is unreachable the device may use the network's DNS (no filtering). Off for kids: the key is omitted, because an explicit `false` showed "yes" in iOS 26 settings while a missing key showed "no" (checked on a device 2026-11-06). Older versions ignore it; takes effect on reinstall (`commands/users/update-profile.ts`). |

Credential model (roadmap 4f): the profile's DoT SNI `<16 hex>.dns.nxd.fi` is the credential for BOTH DoT and DoH — dnsdist reads it from the TLS SNI on DoT and from the `x-nxd-sni` request header on DoH (Caddy copies the client SNI there on its pooled h2c hop; proto 4|5 in `server/dnsdist/dnsdist.conf`'s FFI), `users.cdb` keys the record by the lowercased SNI and `u/<acct>/<user>/<profile>` alias only, and `decide.ts` `lookupUserRecord` looks it up the same way. The old per-profile DoH path `/dns-<hex>` is gone: `rotate-doh-path` is deleted, `rotate-sni` now also re-renders the mobileconfig (the SNI sits inside the DoH URL) and prints "install the profile again", `rotate-download-path` is unchanged. The `profiles.path` column itself was dropped at P7 — one-way `openStore` migration like `ecs`. New credentials are 16 hex (`randomBytes(8)`); profiles created during F4's 32-hex window (`randomBytes(16)`, 2026-11-25) keep their 32-hex SNI and `p-` download path — both shapes stay valid (`isValidDownloadPath`/`isValidProfileSni` and the `@prof` `path_regexp` accept `{16}` and `{32}`) until rotated or the profile is recreated.

### Entropy & Profile Numbering (`10.X.Y.Z` octets — historical, deleted C2-2)
- **Token Entropy**: Generated via `node:crypto.randomBytes` (8 bytes = 16 lowercase hex chars, $2^{64}$ permutations — the current shape; profiles created during F4's window carry the 32-hex/16-byte form, still valid). Brute-force thwarted by the credential miss → `REFUSED` (dnsdist `users.cdb` lookup), Caddy's immediate `abort` on unknown paths (profile downloads) and ufw rate limiting.
- **Octet Scheme** — pre-C1 the injected ECS address; C1 stopped wire injection, C2-2 deleted the scheme entirely (the `users.cdb` `profileNo` byte became a reserved zero; `profiles.ecs` is dropped on open). For the record:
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
| `threat` | `security` | `dyndns`, `threat` | Malware distribution, C2 domains, active phishing, fraudulent shops, dynamic-DNS abuse. |
| `kids` | `kids` | all eight | All `default` protections + adult/NSFW, gambling, piracy, VPN/proxy bypasses, SafeSearch enforcement, iCloud Private Relay (`mask.icloud.com`, `mask-h2.icloud.com`). |
| `none` | `none` | — (empty) | Clean resolver bypass; no blocklists applied (diagnostics/raw access). `add-user` creates it next to `default` for every new user; it gets no public-page card. |

The name is free-form (`isValidName`): `add-profile` maps any name outside the five above to group `none` — an unfiltered profile (`core/profiles/lifecycle.ts`). `none` itself is deliberately not in `PROFILE_CATEGORY_SETS` — unknown names already resolve to the empty category set. Since C1 the bundle decides: the Pi-hole group column is what the same set used to map to (historical).

## 4. Blocklist Feed Matrix

Synchronization via cron: `lists-update` downloads the urls to `/var/lib/nxd/lists/` four times daily at 05:50, 11:50, 17:50 and 23:50 (`/etc/cron.d/nxd`) and rebuilds `blocklist.cdb`; Pi-hole's own `pihole -g` sync is gone since C1 (it died with the stopped FTL; Pi-hole itself was uninstalled at C2-3).

| Feed Name | Target Category | `lists` category | Groups Assigned | License |
| --- | --- | --- | --- | --- |
| **Hagezi PRO** | Ads, trackers, metrics | `ads` | `Default`, `ads`, `kids` | GPLv3 |
| **OISD Big** | Ad & tracking redundancy | `ads` | `Default`, `ads`, `kids` | GPLv3 |
| **Hagezi Pop-Up Ads** | Aggressive popup vectors | `ads` | `Default`, `ads`, `kids` | GPLv3 |
| **Hagezi TIF** | Threat Intelligence (Malware/Phishing)| `threat` | `Default`, `threat`, `kids` | GPLv3 |
| **Hagezi Fake** | Fraudulent ecommerce & scams | `threat` | `Default`, `threat`, `kids` | GPLv3 |
| **xRuffKez CTI** | Threat intel: phishing, malware, scams (DNSBunker CTI, refreshed several times daily) | `threat` | `Default`, `threat`, `kids` | CC0-1.0 |
| **Hagezi DynDNS** | Dynamic DNS services abused for phishing | `dyndns` | `threat`, `kids` | GPLv3 |
| **Hagezi NSFW** | Adult / pornographic content | `adult` | `kids` | GPLv3 |
| **Hagezi Gambling** | Online gambling / casinos | `gambling` | `kids` | GPLv3 |
| **Hagezi nosafesearch**| Engines lacking SafeSearch controls | `nosafesearch` | `kids` | GPLv3 |
| **Hagezi DoH/VPN Bypass**| Public DoH, VPN, Tor exit nodes | `bypass` | `kids` | GPLv3 |
| **Hagezi Anti Piracy** | Piracy sites and services | `piracy` | `kids` | GPLv3 |
| **nxd-ads** (local `file://`) | Finnish ad/tracking servers the other lists miss (repo `core/lists/custom/`) | `ads` | `Default`, `ads`, `kids` | own |
| **nxd-threat** (local `file://`) | Scam/phishing sites targeting Finns (repo `core/lists/custom/`) | `threat` | `Default`, `threat`, `kids` | own |
| **nxd-kids** (local `file://`) | Finnish adult/dating sites the other lists miss + iCloud Private Relay protection (repo `core/lists/custom/`) | `adult` | `kids` | own |

`nxd-whitelist` (repo `core/lists/custom/nxd-whitelist.txt` → `ctx.listsSrcDir`) is a repo-owned global allow list, **not** a `lists` row: `readWhitelistRules` (`core/lists/whitelist.ts`) parses it via `parseListLine` and `buildUsersCdbEntries` merges the names into every profile record's allow rules at `users.cdb` build (`kids`/`threat`/`none` included — the levels per-user allows never reach). It is never fetched (not in `check`'s fetch count) and produces no deny rules. An edit lands on the next `bundle-build` or any store write (`lists-update`'s `writeStore` republishes `users.cdb`, so the 4×/day cron picks it up). Allow beats deny — a whitelist name wins a user's `deny-domain` on the same name+kind — SafeSearch still wins; `why` still reports a hit as `own allow` (the record format has no rule label), while `inspect` splits the names out — `own rules` lists the record's rules minus the whitelist names (a user allow identical to a whitelist name+kind shows only under `whitelist`) and a `whitelist · N` block after the profile blocks lists the file's names in file order. `isWhitelistedHost` is the shared match predicate for `scanPrecheck`'s free `whitelisted` answer and `addScanEntry`'s add guard (`core/lists/entries.ts`).

Commercial use (checked 2026-11-07 from each repo's LICENSE, the OISD list header and abuse.ch terms): Hagezi and OISD GPL-3.0: allowed (GPL duties apply only when redistributing the lists). URLhaus removed 2026-11-07 (abuse.ch terms restrict for-profit use; ~1,900 names, 57% already in Hagezi TIF/Fake, plus 16,000 IPs that DNS cannot block); xRuffKez CTI restored 2026-11-25 (removed 2026-11-23 by owner call; the repo LICENSE checked 2026-11-08 was GPL-2.0-only, SPDX `GPL-2.0-only`) — the `adblock.txt` feed declares CC0-1.0. INVARIANT: a new list needs a license that allows paid use.

### Resolution Hierarchy in dnsdist (stage C1 — the `decide.ts` port)
```
Query -> [1. Own allow rules (Match -> ALLOW)]
      -> [2. Own deny rules (Match -> 0.0.0.0)]
      -> [3. Blocklist categories ∩ profile set (Match -> 0.0.0.0)]
      -> [4. CNAME Uncloaking Target on the response (Blocked -> 0.0.0.0)]
      -> [5. Clean Pass -> unbound :5335]
```
- **Syntax Rules**: Adblock syntax `||example.com^` matches apex and all subdomains; hosts-file syntax `0.0.0.0 example.com` matches exact FQDN only.

### Own Domains (account, user, profile)
- Commands: `allow-domain`, `deny-domain`, `del-domain`, `show-domains`; target `<account> <user> <profile|all>` | `@<account>`. `example.com` = `kind='exact'`, `*.example.com` = `kind='regex'` (`(\.|^)example\.com$` semantics). Max 200 rules per level target — `profile` counts allow+deny together, `user`/`account` count per action (the old `ua_/ud_`, `aa_/ad_` group split). Reserved names: profile `all` (`add-profile` refuses it). `show-domains <account> <user>` (no profile) lists every level affecting the user: user, each profile, account.
- Levels & reach (what `buildUsersCdbEntries`' `ruleApplies` encodes, the Pi-hole group's replacement): `account`/`user` denies hit every profile of the target, their allows only `default`/`ads` profiles (the `aa_`/`ua_` link set); `profile` hits its own. Allow beats deny on name+kind regardless of level; `*.` wildcard rows carry the `below` flag. SafeSearch is not bypassed by an allow (dnsdist decides it before the own-rule check).
- Storage (store-only since C2-1): every write is `core/users/own-domains.ts` over the `own_domains` table through `writeStore` (`users.cdb` re-embeds on the same commit, ~1 s later via the bundle watcher). CLI rows carry `comment='own'`; `del-domain` removes both actions of the name+kind and reports `not-found` when absent; `del-profile`/`del-user`/`del-account` drop their level's rows inside the delete transaction via `deleteOwnDomainRows` (del-profile also drops the user-level rows when the profile was the user's last — the users row goes in the same commit; one audit line covers the whole delete — there is no separate `own-domain drop` line); `openStore` sweeps already-orphaned rows on every open. The domain commands audit `own-domain allow|deny|del <level> <target> <name>`. `show-domains`/`del-domain` read the store and degrade to empty/`not-found` when it is missing. A duplicate add inserts nothing (`INSERT OR IGNORE` → `changes` 0) and the command reports `already present: <domain> for <label>` — the attempt is still audited.
- The `lists` table (roadmap 2b A3) is the blocklist set the live dnsdist path decides from since C1. `lists-update` (cron 4×/day at :50) syncs the table to the repo catalog `LIST_SOURCES` (`core/lists/sources.ts` — url → one of eight categories — `ctx.dependencies.listSources` override for tests) first: missing urls are added, urls that left the catalog are removed, categories update without resetting fetch status. It then downloads each url to `/var/lib/nxd/lists/<sha256(url)[:16]>.txt` — `file://` urls read the deployed copies under `/opt/nxd/dns/lists/` only — and keeps the last good file on a fetch error, a body over 128 MiB (`list too large`), a redirect hop off https (followed hop by hop — every requested url and each resolved `Location` must be `https:` — `insecure redirect`, the non-`https:` final `res.url` check stays as a second layer), a fetched list with zero name-shaped lines (an empty `file://` list is legitimate — the repo owns it) or a fetched list shrinking under a third of the stored `name_count` (`last_error`); `file://` lists skip the shrink check; `check`'s `Lists` row shows ` · fetch ok/total`. A new blocklist goes into `LIST_SOURCES` and the next `lists-update` picks it up — no import step.
- CDB content model (roadmap 2b A4 build, A5 readers, C1 live — dnsdist decides from the bundle since stage C1): `blocklist.cdb` keys are DNS wire-format names (`core/cdb/names.ts` `encodeDnsWireName`), values two-byte category masks (`core/cdb/records.ts`); an adblock `||name^` line marks the name and every descendant (the mask is propagated to listed descendants so dnsdist's most-specific-name walk still hits the nearest listed ancestor's mask), hosts `ip name`/bare names are exact, `@@` exceptions and unparseable lines are skipped and counted, and masks merge bitwise across lists — deterministic reverse-domain order. `users.cdb` keys are each profile's lowercased SNI (the DoH/DoT credential since roadmap 4f — the old `/dns-<hex>` path key is gone) and the `u/<acct>/<user>/<profile>` alias the plain-DNS `BINDS` resolve through (a collision keeps the first record), values version-1 records: the profile's category mask via `PROFILE_CATEGORY_SETS` — `default` → `ads`+`threat`, `ads` → `ads` only, `threat` → `dyndns`+`threat`, `kids` → all eight, `none`/other → empty (the same matrix §4's group assignment encodes; `ads` carries no threat lists — owner call 2026-11-21, matching the Pi-hole `ads` group) — plus stats-off and threat-log-off flags, a reserved byte (was the ECS profile number — always 0 since C2-2), debug expiry, user/account qps and the profile's merged own rules (account/user denies → every profile; account/user allows → `default`/`ads` only — same split as the Pi-hole `aa_`/`ua_` groups; allow beats deny on name+kind; `*.` wildcard rows carry the `below` flag). `config.cdb` (C1) carries `ip` (the `_ip` limit), `safe/<target>` (SafeSearch addresses), `dbg/<acct>/<user>` (debug expiries) and `statkeys` (the stats keep-set — `_all` plus the stats-on `acct/user/profile` keys) — `core/store/publish.ts` `buildConfigCdbEntries`. `why`/`inspect` read the files through `openCurrentCdb` + `core/cdb/decide.ts` — the same semantics dnsdist's Lua decision port runs; the domain decision is own allow → own deny → profile-relevant blocklist categories → allowed, blocklist hit = exact name first then proper ancestors. `why` additionally reports the source list urls behind a profile-relevant blocklist match: because the CDB carries only category masks, `findListSourceHits` (`core/lists/provenance.ts`) re-scans the currently downloaded list files for the matched categories, parsing each line with the same `parseListLine` and matching with the same exact/and-below rule (`hostMatchesNameRule`) the blocklist data uses — a `||name^` line maps a descendant back to its list, an exact-only entry does not; lists in categories the profile does not use are not reported, and scan-entry blocks have no list-file provenance (they enter the CDB directly). The scan is best-effort evidence from the current files at `why` run time — during an in-progress or failed `lists-update` they can differ from the bundle that made the decision, and missing or unreadable files are skipped; there is no caching or index, so a hit reads the relevant list files on the spot.
- Allow beats deny regardless of group or level (an account deny does not block a name a user or profile allowed) — the rule `decide.ts` and dnsdist's decision port enforce since C1 (historically Pi-hole's group ordering did it).

## 5. Kids SafeSearch Engine Spoofing

Implemented inside **dnsdist** via `DNSAction.Spoof` to eliminate forwarding latency and bypass CNAME-blind clients. Since C1 the addresses come from `config.cdb`'s `safe/<target>` keys (built from the store's `safesearch` table since roadmap 4d D2 — `data/safesearch.lua` is gone) and unbound is bypassed for the matched names.

| Target Engine / Scope | Canonical Target | Synthesized Spoof Action |
| --- | --- | --- |
| Google (`google.<tld>`, `www.google.<tld>` — one label only) | `forcesafesearch.google.com` | Resolved A/AAAA destination IPs |
| Bing (`www.bing.com`) | `strict.bing.com` | Resolved A/AAAA destination IPs |
| DuckDuckGo (`duckduckgo.com`, `www.duckduckgo.com`) | `safe.duckduckgo.com` | Resolved A/AAAA destination IPs |
| YouTube (`www.youtube.com`, `m.youtube.com`, `youtubei.googleapis.com`, `youtube.googleapis.com`, `www.youtube-nocookie.com`) | `restrict.youtube.com` | Resolved A/AAAA destination IPs |

- **Updater Daemon**: [`commands/system/safesearch-update.ts`](../../../commands/system/safesearch-update.ts) runs hourly at `:17` via cron. Queries local unbound instance for target A/AAAA IPs and writes the sorted addresses to the `safesearch` table through `writeStore` (roadmap 4d D2 — one `data.log` audit line, and `users.cdb`+`config.cdb` republish in the same bundle version); the table is rewritten only when the addresses change, so `data.log` stays quiet. Retains existing records if upstream resolution fails; a missing store fails `data store missing`.

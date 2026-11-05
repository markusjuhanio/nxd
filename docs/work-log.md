## [2026-11-05 20:25] [nxd] [main] Caddy hardening, public page redesign and live stats, profile failover

**Objective & Rationale**: Owner review of the front door (Caddy), the public page texts and layout, and smaller fixes found on the way.

**Implementation Plan Summary**:
- Caddy (`dns/caddy/Caddyfile`): DoH only GET/POST (others `abort`), request body max 64 KB (`request_body max_size`), unknown profile download path `abort` instead of 404 (`@noprof not file`).
- `safesearch-update.sh`: addresses sorted, file replaced only when they change (file-check alerted several times a day).
- Public page (`public-page.template.html`, `build-public-page.sh`): kids text fixed (blocks search engines without a safe mode, not all), "Where" text fixed (own resolver asks authoritative servers, no Google/Cloudflare, IP not passed on; checked from unbound config: no forward-zone, no ECS module, qname-minimisation), operator named (Markus Ollonqvist, GDPR Art. 13), mailto links, profile tabs (`#kids` deep link), quieter outline buttons, clearer setup steps, "How it works" section (lists, limits, blocked-site help), light/dark theme (`prefers-color-scheme`, colors as CSS variables), Roboto Condensed headings + Open Sans body, title `nxd<omain>.fi`.
- Font bug fixed: `@font-face` for Open Sans 400 declared `font-weight: 400 600`, so bold text used the regular file; each weight now has its own face.
- Live service stats on the page: `public-stats.sh` (cron every minute) writes `_all` totals for 7 days to `/run/nxd-public/stats.json` while the page is on; Caddy serves `/stats.json` only if the file exists (`no-store`); CSP `connect-src 'self'`; leading empty days hidden.
- DoH profiles: `AllowFailover` (iOS/macOS 26+) true except kids (key and place checked from apple/device-management `com.apple.dnsSettings.managed.yaml`).
- `show-domains <user>` lists every level affecting the user (user, each profile, account).
- Home-LAN device with own rules (TV box): Pi-hole MAC client in groups Default + `p_<user>_default` (documented).
- Admin Pi-hole rules kept in Pi-hole (not moved to lists: backed up in Teleporter, per-rule groups); every rule now has a comment with its reason.

**Walkthrough Summary**:
- Caddy: local test (Caddy 2.11.2) GET/POST 200, POST 70 KB 413, PUT/DELETE abort, unknown profile abort; server: `curl -X PUT …/dns-0` → `000 92` (HTTP/2 stream reset), `…/p-0/nxd_doh.mobileconfig` → `000 92`, `check` → `network OK · machine OK`, owner downloaded a real profile OK.
- SafeSearch: first run `wrote`, second run `no change`; `file-check` after the 15:17 cron run → OK.
- Stats: server `/run/nxd-public/stats.json` → `{"updated":"19:31","days":[… {"d":"2026-11-04","q":3480,"b":2054},{"d":"2026-11-05","q":31535,"b":13445}]}`; owner screenshots show the numbers, FI "Päivitetty klo 20.08." and EN "Updated at 20:09.".
- AllowFailover: owner reinstalled a non-kids profile → "Salli vaihto varajärjestelmään: Kyllä".
- `show-domains nxd_tv` on the server: user 0, profile default 1 (`allow cdn.privacy-mgmt.com`), account 0.
- Admin rule comments: `update … where comment is null` → 14 rows (16 rules, 2 iCloud rows had comments).

**Execution Rules**: Page texts and layout in the template, cards and setup steps in `build-public-page.sh`; rebuild with `build-public-page` after deploy.

**Current Status / TODOs**:
- [x] Caddy hardening
- [x] SafeSearch file written only on change
- [x] Public page texts, layout, theme, fonts and stats
- [x] AllowFailover in profiles (non-kids verified on a device)
- [ ] AllowFailover on a kids profile not checked on a device (plist checked locally)
- [ ] Check `trim-stats` first run (2026-11-06 00:20)
- [ ] Pro subscription: "coming soon" note on the page only once decided; needs a business (toiminimi), payments, privacy text for accounts; API and frontend (`app.nxd.fi`) as their own project

**Blockers**: None

## [2026-11-04 12:45] [nxd] [main] Docs: manual.md as the only documentation, Teknologiat expanded

**Objective & Rationale**: Keep one documentation source in the repo. The Google Doc "nxd.fi DNS – dokumentaatio" is no longer maintained; `docs/manual.md` is updated together with code changes.

**Implementation Plan Summary**:
- `docs/manual.md` → Teknologiat rewritten in more detail with worked examples: new sections Verkon perusteet (IP, ports, TCP/UDP, layers) and Satunnaiset tunnisteet (64-bit identifiers); expanded DNS (annotated `dig` output, PTR, rcode table), ECS (flow diagram, `dig +subnet` test), DNSSEC (chain, `dig dnssec-failed.org` test), caches, public-key crypto and hashes (file-check), TLS (what an observer sees), ACME DNS-01 step by step, HTTP status codes seen in `details`, DoH GET `?dns=` decoding, token bucket timeline, NAT table and loopback, firewall chains, WireGuard config, systemd drop-in, journalctl commands and file permissions.
- `docs/manual.md` → Kyselyrajat: Pi-hole `dns.rateLimit` (3000 / 60 s = 50 qps per client) documented as the backstop for LAN and VPN devices that bypass dnsdist; keep it above the dnsdist user limit.

**Walkthrough Summary**:
- Example public IPs use documentation ranges (203.0.113.x, 198.51.100.x), not the real home IP.
- Section names "Julkisen avaimen salaus ja tiivisteet" and "Linuxin palvelut, oikeudet ja lokit" changed; the only cross-reference (Teknologiat → Välimuistit) still matches.
- Unbound rate limits considered and left off: Pi-hole is unbound's only client, and dnsdist already limits per IP, user and account.

**Execution Rules**: Documentation changes go to `docs/manual.md` only.

**Current Status / TODOs**:
- [x] Teknologiat expanded with examples
- [x] Pi-hole rate limit documented
- [ ] Sync KIs if they reference the Google Doc as documentation

**Blockers**: None

## [2026-11-04 12:25] [nxd] [main] Sync KIs with recent code changes

**Objective & Rationale**: Sync Knowledge Items (docs/ki/) with codebase changes from 2026-11-03 and 2026-11-04 work-log entries to maintain KI > Source Code > Documentation > Work Log hierarchy.

**Implementation Plan Summary**:
- Review git diff and work-log entries for changed behavior (macOS profile scope, iCloud Private Relay, ovh-dyn journal, admin hardening, machine health monitoring, name validation).
- Update DNS KI modules to reflect:
  - Caddy admin API unix socket (tcp/2019 removed from expected listeners)
  - Profile generation symlink race fix (root ownership)
  - Name injection prevention (valid_name in resolve-user.inc)
  - ovh-dyn failure logging to journal (not just /var/log/ovh-dyn.log)
  - iCloud Private Relay blocking for kids profile
  - Machine health monitoring enhancements (swap, cpu-wait, ssd warnings, compact details layout)

**Walkthrough Summary**:
- Updated KI-DNS-01: Caddy admin API note (tcp/2019 not in expected listeners)
- Updated KI-DNS-02: kids profile scope now includes iCloud Private Relay (mask.icloud.com, mask-h2.icloud.com)
- Updated KI-DNS-03: added name validation row; updated ovh-dyn log description (journal history)
- Updated KI-DNS-05: enhanced check/details descriptions with new machine health warnings and compact layout

**Execution Rules**: None changed.

**Current Status / TODOs**:
- [x] Sync KI-DNS-01 (Caddy admin API)
- [x] Sync KI-DNS-02 (iCloud Private Relay for kids)
- [x] Sync KI-DNS-03 (name validation, ovh-dyn journal)
- [x] Sync KI-DNS-05 (machine health monitoring)
- [ ] Privacy plan phases remain as documented in the entry "Plan query privacy, own domains and debug mode"

**Blockers**: None

## [2026-11-04 12:10] [nxd] [main] Revise privacy plan: numeric stats, own domains by level

**Objective & Rationale**: Revised plan after the 2026-11-03 discussion. Keep privacyLevel 3 (no query history at all) and add per-profile daily numeric stats counted by dnsdist instead of Pi-hole. Own allow/deny domains are now in scope (no longer "when requested") and built per profile first, with user and account levels prepared. The full revised plan replaces the TODOs in the entry "Plan query privacy, own domains and debug mode".

**Implementation Plan Summary**:
- Stay at `misc.privacyLevel = 3` + `dns.queryLogging = false`. Level 1 (domains hidden, rows kept 24 h) was considered and rejected: the privacy level is global, so it cannot be raised for one customer later without changing it for everyone.
- Stats: dnsdist counts queries and blocked answers (0.0.0.0 / ::) per profile in memory and flushes daily sums to a stats file; numbers only (date, user, profile, queries, blocked), no domains, times or IPs. Per-user `stats = false` flag in `users.lua` skips storing; account rollup for business customers (account totals only by default).
- ads and security profiles give exact "ads blocked" / "threats blocked"; default and kids show "blocked total" (Pi-hole does not report the matching list at level 3).
- Caddy access log: strip the `dns` query parameter (DoH GET carries the encoded domain); IP addresses stay 24 h for abuse handling.
- Own domains: Pi-hole groups per level — `p_<id>` profile, `u_<id>` user, `a_<id>` account; the profile's ECS client is bound to its filter group plus the own groups. Build profile level first; user/account levels use the same helper later.
- `why` and debug mode unchanged.
- DoH over HTTP/3 added as Phase 7 (Caddy `h3`, UDP 443); small gain mainly for browsers, done after the privacy phases.

**Walkthrough Summary**:
- Compared level 1 + nightly aggregation vs level 3 + dnsdist counters; chose level 3 for the simplest true promise ("queries are not stored") and minimal GDPR scope.
- Pi-hole allow wins over deny regardless of group, so an account-level deny cannot be overridden by a profile-level allow, but an allow anywhere overrides blocks; documented as a rule, allow not permitted for kids/security.
- Businesses: one account, one user per employee/device (revocation, rate limits), same profile type; company sees account totals only; DPA needed with a business customer.

**Execution Rules**: Do the phases in order; each phase is deployed and tested before the next. Phase 3 and 5 require Phase 0 results recorded here.

**Current Status / TODOs**: see the revised TODO list in the entry "Plan query privacy, own domains and debug mode".

**Blockers**: None

## [2026-11-03 14:00] [nxd] [main] macOS profile scope, iCloud Private Relay for kids, ovh-dyn history

**Objective & Rationale**: Fix DoH profile install on macOS 26+, let Mail Privacy Protection work for non-kids profiles, and keep a history of DynHost failures.

**Implementation Plan Summary**:
- `update-profile.sh`: top-level `PayloadScope = System` (macOS 26+ rejects a user-scope DNS profile with "VPN Service payload could not be installed", -319; iOS ignores the key); all profiles regenerated with `update-all-profiles`.
- Caddyfile: `header Cache-Control "no-store"` on the profile download route, so browsers do not serve an old profile.
- Pi-hole: `dns.specialDomains.iCloudPrivateRelay = false` (pihole.toml, not in git); `mask.icloud.com` and `mask-h2.icloud.com` exact deny in group kids only (removed from Default).
- `ovh-dyn.sh`: responses other than `nochg` are also written to the journal (`journalctl -t ovh-dyn`); `/var/log/ovh-dyn.log` still holds only the latest response.

**Walkthrough Summary**:
- macOS: profile structure, signature, ServerAddresses and NE preferences were ruled out; the log showed a user-scope install (`<User:501>`); a test profile with `PayloadScope = System` installed.
- Downloaded profile still lacked the key because Safari served it from cache; a private window got the new one, hence `no-store`.
- Mac: with the DoH profile active, `mini` resolves to 127.0.0.1; `~/.ssh/config` `Host mini` now uses `HostName 192.168.0.99`.
- iCloud: verified with `dig +subnet` that the kids ECS gets 0.0.0.0 and others get Apple addresses; iPhone Mail no longer shows "network settings prevent loading content privately".
- Mac sed `a\` joined two lines in `ovh-dyn.sh`; deploy's syntax check caught it, fixed with perl.
- Google Doc and `manual.md` updated (profile install, Yksittäiset estot, ovh-dyn).

**Execution Rules**: None changed.

**Current Status / TODOs**:
- [x] PayloadScope System in DoH profiles
- [x] Cache-Control no-store for profile downloads
- [x] iCloud Private Relay blocked for kids only
- [x] ovh-dyn failures and IP changes in journal
- [ ] ovh-dyn: on failure log router/internet/dns checks (`router ok · internet fail · dns ok`) to tell ISP outages from local DNS faults — implemented 2026-11-05 in `dns/scripts/system/ovh-dyn.sh` (also curl exit code), awaiting first real failure; outages seen 2026-11-02, 2026-11-03, 2026-11-04 17:55 and 2026-11-05 10:15–10:20 (no `enp9s0` link loss in the journal)
- [x] check: warn only when no successful ovh-dyn update for 15 min — dropped by owner 2026-11-05: DynHost is temporary until the VPS move (static IP)
- [x] TV (Google TV) user with default profile + one own allow domain — done 2026-11-05 by the owner: user `nxd_tv`, `allow-domain nxd_tv default cdn.privacy-mgmt.com`, the box added in Pi-hole as a MAC client in groups Default + `p_nxd_tv_default` (home-LAN devices query Pi-hole directly, so no DoT/adb needed); owner confirmed the app works. Documented in `docs/manual.md` (Muut reitit)

**Blockers**: None

## [2026-10-30 10:55] [nxd] [main] Harden admin surface, add machine health to check and details

**Objective & Rationale**: Fix the three security findings (Caddy admin API, symlink race, name injection) and add machine health (memory, swap, CPU pressure, SSD, disk, temperature) to `check` and `details`, fitted to a ~48 column phone terminal.

**Implementation Plan Summary**:
- Caddy admin API moved from `tcp/2019` to `unix//run/caddy/admin.sock`; `caddy.service.d/admin.conf` creates `/run/caddy` (mode 0700); `tcp/2019` removed from the expected listeners in `check-extra.inc`; `systemctl reload caddy` still works.
- `update-profile.sh`: output dir and mobileconfig owned by root (`install -d/-m`), closing the symlink race.
- Name injection: `resolve_user` and new `valid_name` in `resolve-user.inc` reject anything outside `[a-z0-9_]` / `[a-z0-9]`; used in `del-profile`, `rotate-doh-path`, `del-user`, `del-account`.
- `check`: header shows `network OK · machine OK` (CHECK <reason> per side); new warnings `swap`, `cpu-wait` (PSI avg300 >= 10), `ssd` (life or SMART errors); rows for Memory + swap, CPU idle + wait, Top, SSD.
- `details`: rewritten compact layout (DOH, DOT, DNS, VPN, OTHER, SECURITY, UPKEEP, MACHINE) with `row()` helper; MACHINE shows Memory, Top, Pressure, SSD, SSD wear, SSD errors, Disk, Largest, Temp; label width is set per section (`LW`) so short labels do not leave a wide gap.

**Walkthrough Summary**:
- Each change was deployed with `deploy`, then `file-check accept` and `check`; name validation tested with invalid input (`invalid name: ...`, exit 1).
- Caddy reload failed on the first deploy because `/run/caddy` did not exist yet; Caddy restarted fine and `reload` worked afterwards.
- Phone width: values kept to ~33 characters; the "GB written" part was removed from the SSD row in `check` (kept in `details` as SSD wear).
- The Google Doc was updated for these changes except the new `details` layout (MACHINE, SECURITY, UPKEEP sections).

**Execution Rules**: None changed.

**Current Status / TODOs**:
- [x] Caddy admin API on a unix socket
- [x] Symlink race in `update-profile.sh`
- [x] Name injection in del/rotate scripts
- [x] Machine health in `check` (header, warnings, rows)
- [x] Compact `details` with MACHINE section, phone-width fit
- [x] Update `details` description in the Google Doc (MACHINE, SECURITY, UPKEEP sections)
- [ ] Privacy plan, see the entry "Plan query privacy, own domains and debug mode" (revised 2026-11-04)

**Blockers**: None

## [2026-10-29 13:27] [nxd] [main] Plan query privacy, own domains and debug mode

**Objective & Rationale**: No Pi-hole query history (privacyLevel 3) while keeping troubleshooting and numeric stats possible: `why` diagnostics for the admin, a user-started time-limited debug mode, per-profile daily numeric stats counted by dnsdist, and own allow/deny domains via Pi-hole groups (profile level first). Revised 2026-11-04.

**Implementation Plan Summary**:
- Pi-hole: set `misc.privacyLevel = 3` and `dns.queryLogging = false`, flush history; filtering per profile stays unchanged.
- Caddy: strip the `dns` query parameter from the access log; IPs kept 24 h (existing trim).
- Stats: dnsdist response rule counts queries and blocked answers per profile in memory; daily sums written to `/var/lib/nxd-stats/` (numbers only); `stats = false` in `users.lua` skips the user; account rollup.
- `why <user|profile> <domain>`: walk the layers in query order (own domains, SafeSearch, blocklists via `pihole -q` + group mapping) and confirm with a live `dig +subnet` using the profile's ECS address.
- Own domains: `allow-domain`, `deny-domain`, `del-domain`, `show-domains` via the Pi-hole REST API (`http://127.0.0.1:8080/api`) pattern in `pihole-client.sh`; groups `p_<id>` (profile), `u_<id>` (user), `a_<id>` (account) provisioned if absent and bound to the profile's ECS client; `gravity.db` sqlite3 only for read validation. Allow only for Default/ads, deny for all.
- Debug mode: `debug-user` writes user + expiry to `data/debug.lua`; dnsdist logs only that user's queries to `/run/nxd-debug/` (RAM) until expiry; `debug-log` shows them live.

**Walkthrough Summary**:
- Formulated architecture approach matching existing Pi-hole API authentication and ECS routing model.
- Evaluated per-user no-logging options: Pi-hole has no per-client privacy level; rejected a second Pi-hole instance (Docker, double maintenance), dnsdist-side blocking (own lists and groups would move out of Pi-hole) and shared anonymous ECS addresses (breaks per-profile own domains).
- Chose: one Pi-hole at privacyLevel 3 for everyone, own domains stay in Pi-hole groups, troubleshooting via `why` (admin) and a user-started time-limited debug mode logged by dnsdist (RAM only).
- 2026-11-04: level 1 + nightly aggregation rejected (global setting, rows kept 24 h); stats moved to dnsdist counters; own domains brought into scope with three group levels. See the entry "Revise privacy plan: numeric stats, own domains by level".

**Execution Rules**: Do the phases in order; deploy and test each before the next. Phase 3 and 5 require Phase 0 results recorded here. Documentation lives in `docs/manual.md` only (the Google Doc is no longer maintained).

**Current Status / TODOs**:
- [x] Phase 0 – pre-checks (2026-11-04)
  - [x] dnsdist version and Lua support: dnsdist 1.9.16 (LuaJIT). `parseARecord`/`parseAddressRecord` are 2.1.0+ only, but `dr:getContent()` + `newDNSPacketOverlay` work: a test instance (127.0.0.1:5398 → Pi-hole) printed A rdata bytes `0 0 0 0` for a blocked name and real bytes for yle.fi. Counters read rdata via `contentOffset`/`contentLength`.
  - [x] Pi-hole `dns.blocking.mode` = NULL: blocked A → 0.0.0.0, AAAA → :: (counter checks 4 or 16 zero bytes)
  - [x] `pihole.log` at privacyLevel 3: not tested; moot because Phase 1 sets `dns.queryLogging = false`; Phase 1 test confirms the file stays empty
  - [x] Own scripts reading Pi-hole query data: `dns/scripts/check/check-details.sh:66` (DNS line) and `dns/scripts/users/usage.sh:24` (per-profile counts) query `pihole-FTL.db` `queries` → must change; `check` only does a live dig (`dns/scripts/lib/check-extra.inc:17`) and `live` reads the Caddy log and kernel journal (`dns/scripts/system/live.sh:14,36,59`) → unaffected
  - [x] Caddy access log contains DoH GET query strings: 10331 lines with `dns=` in 24 h, all GET over HTTP/2 with no User-Agent (only 3 curl tests had one); DoH clients are the iOS/macOS profiles → the log filter in Phase 1 is required
  - [x] Caddy access log retention: `dns/scripts/system/trim-caddy-log.sh` drops lines older than 24 h and rotated logs older than 24 h, run hourly from `dns/cron/nxd:3` (so at most ~25 h)
- [ ] Phase 1 – Pi-hole without query history
  - [x] Strip the `dns` query parameter from Caddy access logs (log filter); verify no `?dns=` in `/var/log/caddy/access.log` — 2026-11-04: `format filter { wrap json; request>uri query { delete dns } }` in `dns/caddy/Caddyfile` (syntax checked with `caddy adapt` on Caddy v2.11.7); after deploy the last 50 lines had 0 `dns=` and 50 DoH lines; existing lines in `access.log` and rotated `.gz` files were cleaned in place (0 left)
  - [x] Set `misc.privacyLevel = 3` and `dns.queryLogging = false` on the mini (pihole.toml not in git; document the command) — 2026-11-04: key is lowercase `misc.privacylevel`; commands documented in `docs/manual.md` (Pi-hole Asetukset, Siirto uudelle koneelle)
  - [x] `pihole flush` to remove existing history — flush removes only the last 24 h (`/opt/pihole/piholeLogFlush.sh:79-101`); 88410 older rows (2026-11-03) removed with `delete from query_storage; vacuum;` → `queries` count 0
  - [ ] Fix reports that depend on Pi-hole query data (keep DoH counts from Caddy log; DNS line from dnsdist counters after Phase 2) — done in Phase 2 (counts from dnsdist daily sums)
  - [x] Test: ads/kids profiles still block, query log and pihole.log stay empty — kids ECS `mask.icloud.com` → 0.0.0.0, no ECS → Apple IP, `doubleclick.net` → 0.0.0.0, yle.fi resolves; after 65 s `queries` count 0 and `pihole.log` 0 bytes
  - [x] Fix `trim-caddy-log.sh`: shrinking `access.log` in place (`cat "$TMP" > "$LOG"`, `dns/scripts/system/trim-caddy-log.sh:7-11`) while Caddy runs leaves a NUL-filled hole, because Caddy keeps writing at its old offset. Seen 2026-11-04 20:52 after the one-off `?dns=` cleanup (534776 NUL bytes, `grep` saw the file as binary); fixed by stopping Caddy, removing the NULs and starting Caddy. The hourly trim only shrinks `access.log` when it holds lines older than 24 h (low traffic), so the risk is rare but real. Options: trim with Caddy stopped, or let Caddy roll the file by time instead of trimming in place. — implemented 2026-11-05: Caddy rolls the log hourly (`roll_interval 1h`, checked with `caddy adapt` on v2.11.7) and `trim-caddy-log` only deletes rotated files older than 24 h; verified 2026-11-05: first time roll `access-2026-11-05T12-22-58.169-time.log.gz` at 14:22, new `access.log` started, 0 NUL bytes
- [x] Phase 2 – numeric stats (dnsdist) (implemented 2026-11-04, verified 2026-11-05)
  - [x] Response rule counts queries and blocked (0.0.0.0 / ::) per profile in memory — `dns/dnsdist/dnsdist.conf` (tag `nxd` on allowed queries, `addResponseAction` + `isBlocked`); 10 DoH queries for `doubleclick.net` on an idle profile → exactly +10 queries / +10 blocked (a test URL with an extra `&i=` parameter was not counted; real clients do not send it)
  - [x] Flush counters to `/var/lib/nxd-stats/` (owned by `_dnsdist`) — every 60 s and at day change; `2026-11-04.stats` closed at 00:00 and `2026-11-05.stats` started; after `systemctl restart dnsdist` (21:31:11) the file was rewritten (21:33:11) with the same counts, so today's file is reloaded; dir from `dns/system/tmpfiles-dnsdist-stats.conf` (`systemd-tmpfiles --create` run once by hand)
  - [x] `stats = false` flag in `users.lua` (default on) — `set-stats <user> on|off`; `off` removed the user's rows from today's file (within 60 s) and yesterday's file, `usage` showed `(stats off)`, `on` left 0 `stats=false` rows; flagged users still count into `_all`
  - [x] Account rollup helper (totals per account) — in `usage` (sums profiles by `acct`); account and profile sums matched `_all` (1,072 + 25 + 12 = 1,109)
  - [x] Remove stats rows on delete; retention decided by owner: per-profile rows 90 days, `_all` 400 days — `del-profile` and `set-stats off` call `stats_drop` (verified via `set-stats off`; `del-profile` uses the same function, not run on the server); `trim-stats.sh` (cron 00:20) tested locally with sample files (100-day file kept only `_all`, 500-day file deleted), first server run pending
  - [x] `check` / `details` / `usage` DNS line from the counters — `details`: `DNS · today · 1.1k q · blocked 53%` (= `_all`); `usage [days]` reads `stats_sum`, OTHER section removed; `check` unchanged (live dig only)
  - [x] Test: counts match a known number of test queries; files contain only `<user>/<profile> <queries> <blocked>` and `_all` (no names, times or IPs)
- [x] Phase 3 – `why <user> <profile> <domain>` (implemented and verified 2026-11-05)
  - [x] Resolve profile, ECS address (users.lua) and Pi-hole groups (gravity.db) — `dns/scripts/check/why.sh` (same group query as `show-profile.sh:21`)
  - [x] Check own domains, SafeSearch rules (safesearch.lua, kids), blocklists — Pi-hole API `/api/search/<domain>?partial=false` (verified on the server: returns own rules with `type`/`kind`/`groups` and list hits with `address`/`type`/`groups`; finds `ib.adnxs.com` via `||adnxs.com^`; `pihole -q` needs the web password in v6, so the API with the app password is used), filtered to the profile's group ids; own groups `p_`/`u_`/`a_` are covered automatically once Phase 4 adds them
  - [x] Live answer: through the full chain with the profile's DoT name (`dig +tls +tls-hostname`, as in `add-profile.sh:70`) instead of `dig +subnet` to Pi-hole, so SafeSearch and limits are included
  - [x] Compact one-line-per-layer output (labels ≤ 10 chars, phone width)
  - [x] Add `why` to `dns/links` and the `commands` list (`dns/scripts/` is deployed as a directory, no manifest line needed)
  - [x] Test (server, 2026-11-05): `ib.adnxs.com` → lists `popupads.txt, pro.txt (+1)`, 0.0.0.0, reason blocklist; `doubleclick.net` → own deny `regex (\.|^)doubleclick\.net$`, reason own deny rule; `yle.fi` → 18.165.122.23, allowed; `nxd_public kids www.google.com` → 216.239.38.120, SafeSearch; `yle.fi;id` → invalid domain, exit 1; unknown profile → profile not found, exit 1
- [x] Phase 4 – own domains (profile level first) (implemented and verified 2026-11-05)
  - [x] Group helper `dns/scripts/lib/own-domains.inc`: group `p_<user>_<profile>` created on the first rule, profile's client linked besides its filter group; `u_`/`a_` levels later with the same helper
  - [x] `allow-domain`, `deny-domain`, `del-domain`, `show-domains` under `dns/scripts/users/`
  - [x] Exact domain or `*.domain` = domain + subdomains (regex `(\.|^)domain\.fi$`)
  - [x] Allow only for default and ads profiles; deny for all; names and domains validated; max 200 rules per profile
  - [x] Shared rows: `domainlist` is `UNIQUE(domain, type)` and an insert trigger adds group 0 (checked on the server); new rows get comment `own` and lose group 0, existing (admin) rows only get the profile's group linked/unlinked; `own` rows without groups are deleted. Type codes 1 (exact deny) and 3 (regex deny) checked on the server; 0 (exact allow) confirmed by `why` (API kind exact, type allow)
  - [x] Deviation from the plan: direct SQL on `gravity.db` in one transaction + `pihole reloadlists` instead of the REST API (several linked changes must be atomic; same method as the kids iCloud rule)
  - [x] Document: Pi-hole allow wins over deny across groups — in `docs/manual.md` (Suodatus) and KI-DNS-02
  - [x] `del-profile` drops the group, its links and unused `own` rows (`del-user` deletes via `del-profile`; `del-account` requires no users)
  - [x] Registered in `dns/links` and the `commands` list (`dns/scripts/` is deployed as a directory)
  - [x] Local test (Python sqlite mock of the server schema): shared row between two profiles, admin regex row kept with its groups after add/del, unused `own` row deleted, group dropped
  - [x] Test on the server (2026-11-05): `allow-domain nxd_markus default criteo.com` → `why` own allow `exact criteo.com`, 23.185.0.4, while `nxd_public/default` stayed 0.0.0.0 (blocklist); shared row: allowed on `nxd_public/default`, removed from `nxd_markus/default` → public kept the allow, markus blocked again; `deny-domain nxd_public default '*.yle.fi'` → `areena.yle.fi` own deny regex, 0.0.0.0; allow on kids refused (exit 1); admin `(\.|^)doubleclick\.net$` row: `- · Default, ads, kids` → `+ p_nxd_public_default` → back to `- · Default, ads, kids`; `del-profile nxd_public test` removed group `p_nxd_public_test` and its `example.org` row; test rules removed afterwards (`own` rows 0). Empty groups `p_nxd_markus_default` and `p_nxd_public_default` remain (harmless; reused on the next rule)
- [x] Phase 4b – own domains at user and account level (implemented and verified 2026-11-05; `del-user`/`del-account` drop not run on the server)
  - [x] Target syntax `<user> <profile>` | `<user> all` | `@<account>` for `allow-domain`, `deny-domain`, `del-domain`, `show-domains`; `add-profile` refuses the profile name `all`
  - [x] Groups `ud_`/`ua_<user>`, `ad_`/`aa_<account>`: deny groups hold all profiles, allow groups only default/ads profiles (no bypass of kids/security)
  - [x] `own_link_profile` keeps memberships after `add-profile` and `sync-pihole-clients` (fix: `pihole-client.sh add` deletes and recreates the client with only its filter group, `dns/scripts/lib/pihole-client.sh:28-32`, so `sync-pihole-clients` would have dropped phase 4 profile groups too; it now also ignores own groups when picking the filter group)
  - [ ] `del-user` / `del-account` drop the user/account groups (local mock test only; not run on the server, no spare user)
  - [x] Owner change 2026-11-05: profile-level allow on kids/security asks `(y/n)` instead of refusing (admin fixes false positives); user/account allows still exclude kids/security
  - [x] Local test (Python sqlite mock): user deny on all 3 profiles, user allow only on default, account deny on all users, new profile linked to 3 existing groups, user-level delete and drop, account drop, extra argument and unknown account refused
  - [x] Test on the server (2026-11-05, fccfb37): `deny-domain markus all example.org` → `why` default and none: `own deny rule`, `0.0.0.0` (none has no lists); `allow-domain markus all doubleclick.net` → default answers `64.233.162.101` (allow beats the admin regex deny); temporary `add-profile markus kids` → groups `kids,ud_nxd_markus` (no `ua_`), `why` kids → `0.0.0.0`; profile allow on kids: `y` → `64.233.162.101`, `n` → `cancelled`, `show-domains` 0; `sync-pihole-clients` → groups unchanged; `deny-domain @nxd nxdtest.invalid` → `why` minna/default and markus/kids blocked via `ad_nxd`; cleanup: `del-domain` ×3, `del-profile markus kids` → `p_nxd_markus_kids` gone, `own rows: 0`. Fix found: user-level allow printed `(all profiles) (default and ads profiles)`, now `nxd_markus (default and ads profiles)`
- [x] Phase 5 – debug mode (implemented and verified 2026-11-05)
  - [x] `debug-user <user> [minutes|off]` (default 15, max 60) writes user + expiry to `data/debug.lua` — `dns/scripts/check/debug-user.sh` (keeps other running modes, drops expired ones; `off` deletes the log at once)
  - [x] dnsdist re-reads the file every 3 s (`maintenance()`); logs `HH:MM:SS profile TYPE name result` to `/run/nxd-debug/<user>.log` (RAM only): response rule (`ok`/`blocked`), SafeSearch spoof (`safesearch`), limit refusals (`refused (limit)`); tags `nxdu`/`nxdp` carry user and profile to the response rule
  - [x] `debug-log <user>` shows lines live (`tail -F`), refuses when debug is not on
  - [x] Expiry handled by dnsdist (`debugExpire` in `maintenance()`: closes and deletes logs whose time is over) instead of a separate timer; max 5000 lines per user; fix `accc10a`: the log is deleted whenever dnsdist closes it (a query in the ≤3 s window after `off` could recreate the file)
  - [x] Create `/run/nxd-debug` at boot, writable by `_dnsdist` — `dns/system/tmpfiles-dnsdist-stats.conf`
  - [x] Validate dnsdist config before restart (`dnsdist --check-config`, done by `deploy`); Lua syntax checked locally (luaparse)
  - [x] Add `debug-user`, `debug-log` to `dns/links` and the `commands` list
  - [x] Test on the server (2026-11-05): `debug-user nxd_markus 5` → only `nxd_markus.log` in `/run/nxd-debug`, 1 min = 570 blocked / 296 ok (owner had an adblock test page open); `off` → 0 files, `debug-log` refuses (exit 1); `debug-user nxd_markus 1` → file during, 0 files after 80 s; `nxd_public` log lines `kids A www.google.com safesearch` and `default A doubleclick.net blocked`; Pi-hole `queries` 0
  - [x] Finding: `pihole.log` is not empty with `dns.queryLogging false` — it holds home-LAN DHCP events (device name, MAC, IP) and dnsmasq errors, no queries; rotated at midnight. Documented in `docs/manual.md` (Data ja säilytys) and KI-DNS-04. It also showed `10:17:50 dnsmasq: TCP connection failed: Resource temporarily unavailable` inside the 10:15–10:20 ovh-dyn outage
- [ ] Phase 6 – docs and public page (docs and privacy text done 2026-11-05; DPA deferred)
  - [x] Update `docs/manual.md` (Suodatus, Tietoturva, Data ja säilytys, Komennot) and `commands` list — done phase by phase (Caddy log filter, Pi-hole anonymous mode, daily stats, `why`, own domains, debug mode, retention table)
  - [x] Privacy text FI/EN on the public page: no query history, numeric daily stats (can be turned off), IPs 24 h for abuse handling; verify Caddy and dnsdist logs match it — updated 2026-11-05 in `dns/scripts/system/public-page.template.html` (data processed, where, retention, rights; public profiles are shared, so daily numbers are not linked to a person); `debug-user` refuses `nxd_public`; page is off, so rebuild with `build-public-page` when it is turned on; verified: `debug-user nxd_public 1` → refused (exit 1), `build-public-page` output contains the new text (2 × "stored", 2 × "tallenneta")
  - [ ] Business customers: account totals only by default; DPA template — deferred by owner 2026-11-05 until the first business customer (base: EU Commission standard contractual clauses 2021/915, Art. 28 GDPR)
- [x] Phase 7 – DoH over HTTP/3 (implemented and verified 2026-11-05)
  - [x] Caddyfile: `protocols h1 h2 h3`
  - [x] ufw: allow UDP 443 (`sudo ufw allow 443/udp`, documented in manual: Yhteysrajat, Siirto uudelle koneelle) plus per-IP limits for UDP — owner chose the same limits as TCP: `connlimit` 200 and new flows (`--ctstate NEW`) 120/min burst 200, LAN excluded (`dns/ufw/before.rules`, `before6.rules`)
  - [x] Router: port forward UDP 443 to the mini (owner) — the router rule `443 ~ 443` is type BOTH (TCP + UDP)
  - [x] `check-extra.inc`: `udp/443` was already in the expected listeners (`dns/scripts/lib/check-extra.inc:31`), no change
  - [x] Test (server, 2026-11-05): `ss` → caddy on `*:443` UDP; DoH over HTTP/2 → `HTTP/2 200` + `alt-svc: h3=":443"; ma=2592000`; `curl --http3-only` locally → `3 200`; via the public address → `3 200`, logged as `HTTP/3.0` from the public IP (so through the new ufw UDP rules); `ufw status` shows 443/udp (v4, v6); `check` → `network OK · machine OK`
  - [x] Update `docs/manual.md` (ports, firewall, Caddy, Teknologiat) and KI-DNS-01/03
- [ ] Add future domains (`api`, `frontend`) when implemented
- [ ] VPS move (owner 2026-11-05): public page to the root `nxd.fi`, DNS stays on `dns.nxd.fi` (DoH, DoT `*.dns.nxd.fi`, profile downloads); download links on the page become absolute `https://dns.nxd.fi/p-...`; drop DynHost (static IP)

**Blockers**: None

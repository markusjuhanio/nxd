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
- [ ] Privacy plan phases 0–5 unchanged, see the entry "Plan query privacy, own domains and debug mode"

**Blockers**: None

## [2026-10-29 13:27] [nxd] [main] Plan query privacy, own domains and debug mode

**Objective & Rationale**: No Pi-hole query logging (privacyLevel 3) while keeping troubleshooting possible: `why` diagnostics for the admin, a user-started time-limited debug mode, and per-profile own allow/deny domains via Pi-hole groups.

**Implementation Plan Summary**:
- Pi-hole: set `misc.privacyLevel = 3` and `dns.queryLogging = false`, flush history; filtering per profile stays unchanged.
- `why <user|profile> <domain>`: walk the layers in query order (own domains, SafeSearch, blocklists via `pihole -q` + group mapping) and confirm with a live `dig +subnet` using the profile's ECS address.
- Own domains: `allow-domain`, `deny-domain`, `del-domain`, `show-domains` via the Pi-hole REST API (`http://127.0.0.1:8080/api`) pattern in `pihole-client.sh`; per-profile group `u_<id>` provisioned if absent and bound to the profile's ECS client; `gravity.db` sqlite3 only for read validation. Allow only for Default/ads, deny for all.
- Debug mode: `debug-user` writes user + expiry to `data/debug.lua`; dnsdist logs only that user's queries to `/run/nxd-debug/` (RAM) until expiry; `debug-log` shows them live.

**Walkthrough Summary**:
- Formulated architecture approach matching existing Pi-hole API authentication and ECS routing model.
- Evaluated per-user no-logging options: Pi-hole has no per-client privacy level; rejected a second Pi-hole instance (Docker, double maintenance), dnsdist-side blocking (own lists and groups would move out of Pi-hole) and shared anonymous ECS addresses (breaks per-profile own domains).
- Chose: one Pi-hole at privacyLevel 3 for everyone, own domains stay in Pi-hole groups, troubleshooting via `why` (admin) and a user-started time-limited debug mode logged by dnsdist (RAM only).
- Documented the full plan in Google Doc "nxd.fi DNS – dokumentaatio", section "Suunnitelma: yksityisyys ja vianetsintä", and the TODOs below.

**Execution Rules**: Phase 2 and 4 require Phase 0 results recorded here; skip Phase 3 until requested.

**Current Status / TODOs**:
- [ ] Phase 0 – pre-checks
  - [ ] dnsdist version and Lua support: can a response action read the A record (0.0.0.0) or only rcode
  - [ ] Pi-hole `dns.blocking.mode` (NULL/0.0.0.0 vs NXDOMAIN)
  - [ ] Does `dns.queryLogging` write domains to `/var/log/pihole/pihole.log` at privacyLevel 3
  - [ ] List own scripts reading Pi-hole query data (`check`, `details`, `usage`, `live`)
  - [ ] Check whether Caddy access log contains DoH GET query strings (`?dns=`)
- [ ] Phase 1 – Pi-hole without query logging
  - [ ] Set `misc.privacyLevel = 3` and `dns.queryLogging = false` on the mini (pihole.toml not in git; document the command)
  - [ ] `pihole flush` to remove existing history
  - [ ] Fix reports that depend on Pi-hole query data (keep DoH counts from Caddy log)
  - [ ] Strip the `dns` query parameter from Caddy access logs (log filter); verify no `?dns=` in `/var/log/caddy/access.log`
  - [ ] Test: ads/kids profiles still block, query log and pihole.log stay empty
- [ ] Phase 2 – `why <user|profile> <domain>`
  - [ ] Resolve profile, ECS address (users.lua) and Pi-hole groups (gravity.db)
  - [ ] Check own domains (group `u_<id>`), SafeSearch rules (safesearch.lua, kids), blocklists (`pihole -q` + list-to-group mapping)
  - [ ] Live answer via Pi-hole with the profile's ECS (`dig +subnet`)
  - [ ] Compact one-line-per-layer output
  - [ ] Add `why` to `dns/links`, `dns/manifest` and the `commands` list
- [ ] Phase 3 – own domains (build when first requested)
  - [ ] Implement `allow-domain` and `deny-domain` scripts under `dns/scripts/users/` (plus `del-domain`, `show-domains`)
  - [ ] Add dynamic Pi-hole group creation helper in `dns/scripts/lib/` (group `u_<id>` per profile, client bound to profile group + own group)
  - [ ] Exact domain or domain + subdomains (regex `(\.|^)domain\.fi$`)
  - [ ] Allow only for Default and ads profiles; deny for all; validate names and domains
  - [ ] `del-profile` / `del-user` also remove the own group and its domains
  - [ ] Update `dns/manifest`, `dns/links` and the `commands` list for deployment
- [ ] Phase 4 – debug mode
  - [ ] `debug-user <user> [minutes|off]` (default 15, max 60) writes user + expiry to `data/debug.lua`
  - [ ] dnsdist re-reads the file every few seconds (`maintenance()`); response rule logs time, domain, type, blocked/allowed to `/run/nxd-debug/<user>.log` (RAM only)
  - [ ] `debug-log <user>` shows lines live
  - [ ] Timer removes expired modes and their logs every minute; cap file size, one mode per user
  - [ ] Create `/run/nxd-debug` at boot, writable by `_dnsdist` (tmpfiles.d or `RuntimeDirectory=` in the dnsdist drop-in)
  - [ ] Validate dnsdist config before restart (`dnsdist --check-config`); deploy via repo
  - [ ] Add `debug-user`, `debug-log` to `dns/links`, `dns/manifest` and the `commands` list
  - [ ] Test: mode on, query visible, expiry removes file, pihole.log unchanged
- [ ] Phase 5 – docs and public page
  - [ ] Update Google Doc (Suodatus, Tietoturva, Data ja säilytys, Komennot) and `commands` list
  - [ ] Privacy text FI/EN on the public page; verify Caddy and dnsdist logs match it
- [ ] Add future domains (`api`, `frontend`) when implemented

**Blockers**: None
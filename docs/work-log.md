## [2026-10-29 13:27] [nxd] [main] Plan user-level domain allow/deny filtering

**Objective & Rationale**: Design CLI tools (`allow-domain`, `deny-domain`) allowing users to whitelist or block domains per account/user with dynamic Pi-hole group provisioning. (<50w)

**Implementation Plan Summary**:
- Implement `allow-domain` and `deny-domain` CLI scripts using Pi-hole REST API (`http://127.0.0.1:8080/api`) pattern established in `pihole-client.sh`.
- Automatically provision dedicated user/account groups in Pi-hole if absent and bind profile ECS client IPs.
- Use `gravity.db` sqlite3 queries strictly for fast read validation.

**Walkthrough Summary**:
- Formulated architecture approach matching existing Pi-hole API authentication and ECS routing model.
- Documented feature plan and pending TODOs.
- Extended plan: no Pi-hole query logging (privacyLevel 3), `why` diagnostics, user-started debug mode via dnsdist (full plan in Google Doc "nxd.fi DNS – dokumentaatio", section "Suunnitelma: yksityisyys ja vianetsintä").

**Current Status / TODOs**:
- [ ] Phase 0 – pre-checks
  - [ ] dnsdist version and Lua support: can a response action read the A record (0.0.0.0) or only rcode
  - [ ] Pi-hole `dns.blocking.mode` (NULL/0.0.0.0 vs NXDOMAIN)
  - [ ] Does `dns.queryLogging` write domains to `/var/log/pihole/pihole.log` at privacyLevel 3
  - [ ] List own scripts reading Pi-hole query data (`check`, `details`, `usage`, `live`)
- [ ] Phase 1 – Pi-hole without query logging
  - [ ] Set `misc.privacyLevel = 3` and `dns.queryLogging = false` on the mini (pihole.toml not in git; document the command)
  - [ ] `pihole flush` to remove existing history
  - [ ] Fix reports that depend on Pi-hole query data (keep DoH counts from Caddy log)
  - [ ] Test: ads/kids profiles still block, query log and pihole.log stay empty
- [ ] Phase 2 – `why <user|profile> <domain>`
  - [ ] Resolve profile, ECS address (users.lua) and Pi-hole groups (gravity.db)
  - [ ] Check own domains (group `u_<id>`), SafeSearch rules (safesearch.lua, kids), blocklists (`pihole -q` + list-to-group mapping)
  - [ ] Live answer via Pi-hole with the profile's ECS (`dig +subnet`)
  - [ ] Compact one-line-per-layer output
- [ ] Phase 3 – own domains (build when first requested)
  - [ ] Implement `allow-domain` and `deny-domain` scripts under `dns/scripts/users/` (plus `del-domain`, `show-domains`)
  - [ ] Add dynamic Pi-hole group creation helper in `dns/scripts/lib/` (group `u_<id>` per profile, client bound to profile group + own group)
  - [ ] Exact domain or domain + subdomains (regex `(\.|^)domain\.fi$`)
  - [ ] Allow only for Default and ads profiles; deny for all; validate names and domains
  - [ ] `del-profile` / `del-user` also remove the own group and its domains
  - [ ] Update `dns/manifest` and `dns/links` for deployment
- [ ] Phase 4 – debug mode
  - [ ] `debug-user <user> [minutes|off]` (default 15, max 60) writes user + expiry to `data/debug.lua`
  - [ ] dnsdist re-reads the file every few seconds (`maintenance()`); response rule logs time, domain, type, blocked/allowed to `/run/nxd-debug/<user>.log` (RAM only)
  - [ ] `debug-log <user>` shows lines live
  - [ ] Timer removes expired modes and their logs every minute; cap file size, one mode per user
  - [ ] Test: mode on, query visible, expiry removes file, pihole.log unchanged
- [ ] Phase 5 – docs and public page
  - [ ] Update Google Doc (Suodatus, Tietoturva, Data ja säilytys, Komennot) and `commands` list
  - [ ] Privacy text FI/EN on the public page; verify Caddy and dnsdist logs match it
- [ ] Add future domains (`api`, `frontend`) when implemented

**Blockers**: None
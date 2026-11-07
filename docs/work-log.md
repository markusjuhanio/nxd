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
- Default limits 50 qps per profile, 150 per account, `nxd_public` 1000 (`@nxd` no limit); existing users changed to match (commit ab3a165).
- Admin Pi-hole rules kept in Pi-hole (not moved to lists: backed up in Teleporter, per-rule groups); every rule now has a comment with its reason.

**Walkthrough Summary**:
- Caddy: local test (Caddy 2.11.2) GET/POST 200, POST 70 KB 413, PUT/DELETE abort, unknown profile abort; server: `curl -X PUT …/dns-0` → `000 92` (HTTP/2 stream reset), `…/p-0/nxd_doh.mobileconfig` → `000 92`, `check` → `network OK · machine OK`, owner downloaded a real profile OK.
- SafeSearch: first run `wrote`, second run `no change`; `file-check` after the 15:17 cron run → OK.
- Stats: server `/run/nxd-public/stats.json` → `{"updated":"19:31","days":[… {"d":"2026-11-04","q":3480,"b":2054},{"d":"2026-11-05","q":31535,"b":13445}]}`; owner screenshots show the numbers, FI "Päivitetty klo 20.08." and EN "Updated at 20:09.".
- AllowFailover: owner reinstalled a non-kids profile → "Salli vaihto varajärjestelmään: Kyllä".
- Limits: `rate-limit` on the server → `@a879a4e 150`, `a879a4e_ilse 50`, `ip 200`, `nxd_markus 50`, `nxd_minna 50`, `nxd_public 1000`, `nxd_tv 50` (refusal counters were empty before, so old limits were not being hit).
- `show-domains nxd_tv` on the server: user 0, profile default 1 (`allow cdn.privacy-mgmt.com`), account 0.
- Admin rule comments: `update … where comment is null` → 14 rows (16 rules, 2 iCloud rows had comments).

**Execution Rules**: Page texts and layout in the template, cards and setup steps in `build-public-page.sh`; rebuild with `build-public-page` after deploy.

**Current Status / TODOs**:
- [x] Caddy hardening
- [x] SafeSearch file written only on change
- [x] Public page texts, layout, theme, fonts and stats
- [x] AllowFailover in profiles (non-kids verified on a device)
- [x] KIs synced (`sync-kis` 2026-11-05 21:00): KI-DNS-01 public page routes + LAN MAC client, -02 AllowFailover + admin rule comments, -03 public page CSP/headers corrected (Referrer-Policy is `no-referrer`, CSP had stale `img-src 'self'`); per-IP limit corrected in KI-DNS-03 and manual (said 100 qps; code default 50 when unset, `dnsdist.conf:93`; server `rate-limit` → `ip 200 qps`), -04 stats file + cron + SafeSearch write-on-change, -05 public stats
- [x] AllowFailover on a kids profile checked on a device 2026-11-06: explicit `<false/>` showed "Kyllä", key omitted showed "Ei"; kids now omit the key (`update-profile.sh:41`); deployed 20f96cc, `update-all-profiles` run, `check` ok, test copy removed
- [x] `trim-stats` first run 2026-11-06 00:20: cron ran it without errors, stats files intact (2026-11-04..06, no `.tmp`); nothing old enough to trim yet, so the deleting path is untested until 2027-02 (90-day rows)
- [ ] Pro subscription: "coming soon" note on the page only once decided; needs a business (toiminimi), payments, privacy text for accounts; API and frontend (`app.nxd.fi`) as their own project Lists checked 2026-11-07: all allow paid use (GPL-3.0, MIT, Unlicense); URLhaus removed.
- [ ] Idea, with app.nxd.fi / Pro: per-profile stats longer than 90 days as monthly totals (e.g. 13 months; daily rows still 90 days), privacy text updated at the same time
- [x] ovh-dyn failure diagnostics (`router · internet · dns` in the journal, `dns/scripts/system/ovh-dyn.sh`): first real failures 2026-11-06: 09:50–10:20 every run (`curl 28`, then `curl 7` · router ok · internet fail), 10:25 and 11:10 `router fail`, 12:25 again internet fail; the fault is past the router (ISP line or modem), not the mini. `dns ok` likely answered from the local cache, so that probe does not separate cases (resolver of the mini not checked)
- [ ] Internet outages almost daily (2026-11-02, -03, -04 17:55, -05 10:15–10:20, -06 09:50–10:25 and 12:25): WAN drops first, about 85 s later the mini's LAN link drops for 6 s (09:51:49, 12:26:48; modem's own reaction, kernel `enp9s0: Link is down`); longer LAN drops 10:22:59–10:25:06 and 11:07:29–11:11:12 were the owner restarting the modem, which brings the internet back; the 09:50 outage did not recover by itself in 35 min. Next: modem log / ISP with these times. Side note: `ata1: hard resetting link` 11:22:21 (one SATA reset on the mini; watch for more, then SMART)
- [x] `del-user` / `del-account` drop of own-domain groups, server test 2026-11-06 with throwaway account `ztest` / user `ztest_u1`: allows at profile, user and account level created `p_ztest_u1_default`, `ua_ztest_u1`, `aa_ztest` + 3 own rows; `del-account` refused while the user existed; `del-user` removed profile and user groups and rows, account level stayed; `del-account` removed the rest; groups and domainlist identical to the baseline (`diff`), no `ztest` in accounts/users/limits, Pi-hole client gone; temp files removed
- [ ] DPA template for business customers (account totals only by default): deferred by owner until the first business customer (base: EU standard contractual clauses 2021/915, GDPR Art. 28)
- [ ] Add future domains (`api`, `frontend`) when implemented
- [ ] VPS move: public page to the root `nxd.fi`, DNS stays on `dns.nxd.fi` (DoH, DoT `*.dns.nxd.fi`, profile downloads); download links on the page become absolute `https://dns.nxd.fi/p-...`; drop DynHost (static IP)
- [x] Caddy 2.11.7 → 2.11.9 with `update-caddy` 2026-11-06 (build about 8 min, `Valid configuration`, `ok: Caddy running, version v2.11.9`); `check` right after: machine CHECK load cpu-wait (build), 30 min later `network OK · machine OK`, wait 0.19%; `/usr/bin/caddy.prev` removed (owner confirmed)
- [x] `check`: new row `Queries` (today's queries and block % from dnsdist `_all`), duplicate DoH counting removed from `lib/check-extra.inc`; deployed 0896f80, server `check` → `Queries · 6.4k today · 23% blocked` (then changed to a whole number like the other rows), `network OK · machine OK`
- [x] `usage`: header shows `(data from <date>)` / `(no data)` when the stats start later than the asked period; `TOTAL` label shortened to `all (incl. stats off, deleted)`; deployed ca95f10, server `usage 7` → `USAGE · last 7 days (data from 2026-11-04)`
- [x] Public page stats: 2×2 grid today / 7 d / 30 d / all time with block % bars (graph removed); `_all` kept for good (`trim-stats` only strips profile rows after 90 days); deployed 87fa4cf, `build-public-page` + `public-page on`, server `stats.json` → `{"from":"2026-11-04","p":[4 periods]}`, page checked on a phone 2026-11-07
- [x] Public page layout: tried profiles first with "Profiilit" and "Tilastot" headings (d564afb, checked on a phone 2026-11-07), owner chose to go back: statistics at the top, no headings (8f4146c, checked on a phone); intro text kept as "Yksityinen DNS" (not "Suomalainen"); page then turned off on purpose (`public-page off`, not public yet)
- [x] Blocklist licenses checked 2026-11-07 (Hagezi, OISD GPL-3.0 from repo LICENSE and list header; Perflyst MIT; Blocklist Project Unlicense): commercial use allowed. URLhaus (curbengh filter, abuse.ch terms restrict for-profit use) removed: 1,942 names (57% already in Hagezi TIF/Fake) + 16,123 IPs. Added Hagezi DynDNS (security, kids, 1,519) and Anti Piracy (kids, 59,699). Server: changes via the Pi-hole web UI (direct `delete from adlist` failed on a foreign key, nothing changed), groups checked in gravity.db, `pihole -g` → 2,844,706 domains (2,481,548 unique), both new lists status 1
- [x] Font licenses checked 2026-11-07: Open Sans = SIL OFL 1.1, Roboto Condensed = Apache 2.0 (from the font name tables; earlier "both OFL" was wrong); both allow paid use but need the licence text with the files. Fonts moved into the repo (`dns/public/fonts/`, @fontsource 5.3.0) with `LICENSE-open-sans.txt` and `LICENSE-roboto-condensed.txt`, manifest line added, `build-public-page` copies them to `/srv/public-built/fonts` and `/srv/public-root/fonts` (no more manual placing). First deploy 8ebdda0: rsync could not create the missing parent `/opt/nxd/dns/public` and deploy still said `deployed`; `build-public-page` then removed the old fonts before its copy failed (page was off). Fixed: deploy creates the target dir and stops on a copy error; build-public-page checks the fonts exist first

**Blockers**: None

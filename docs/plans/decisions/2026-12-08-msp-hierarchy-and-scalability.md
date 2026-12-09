# Decision: MSP reseller hierarchy and infrastructure scalability

Date: 2026-12-08. Report only — nothing was changed.

**In short:** The core DNS engine (`dnsdist` + read-only CDB files + `unbound`) scales well for IT support companies (MSPs) reselling `nxd`, because the old 8,382-user limit is gone and profile lookups take constant time. **However, mapping `Account = IT company, User = customer company, Profile = employee` does not work in today's code.** In `nxd`, `Profile` is a filter policy (`default`, `ads`, `threat`, `kids`, `none`), not a person — naming a profile after an employee turns off all blocklists for that person. The right model is already noted in the roadmap (`Partner → Account (customer company) → User (employee or device group) → Profile (filter policy)`). Recommendation: **option 2** — add a small `partner` layer to the store and design API v1 login/roles around it now, before writing API auth, and leave heavy scaling work (office NAT limits, bulk provisioning, multi-node HA) for the VPS and pilot phase.

Terms used below:

- **MSP (Managed Service Provider):** an IT support company that manages IT and security for several customer companies.
- **CDB:** the read-only key-value files (`blocklist.cdb`, `users.cdb`, `config.cdb`) that `dnsdist` reads directly for fast lookups.
- **NAT IP:** one shared public IP address used by an entire office behind a single router.
- **Noisy neighbor:** one customer's traffic spike uses up a shared limit and breaks service for other customers.

## Question

Is the current infrastructure suitable and scalable for an IT support company (MSP) reselling DNS filtering to multiple customer companies using `Account → User → Profile`, and should we change anything now?

## Current state

### 1. Why `Account = IT company, User = customer company, Profile = employee` breaks today

Every tier in the current codebase has a fixed technical job (`core/`, `server/dnsdist/dnsdist.conf`):

- **Profile name chooses the blocklist categories.** `PROFILE_CATEGORY_SETS` maps only four exact names (`default`, `ads`, `threat`, `kids`) to blocklists; any other name (such as `matti` or `laptop1`) gets an empty category set — **zero filtering** (`core/lists/sources.ts:98-111`). SafeSearch also checks `rec.profile == "kids"` (`server/dnsdist/dnsdist.conf:594`).
- **Inherited allow rules only reach `default` and `ads`.** Account-level and user-level allows skip any profile with another name (`core/users/users-cdb.ts:35,60-63`). Also, `add-user` automatically creates `default` and `none` profiles (`core/users/lifecycle.ts:85,127`), `'all'` is reserved (`core/profiles/lifecycle.ts:157`), and the Apple `.mobileconfig` title formats `nxd.fi – <User> (<Profile>)` (`core/profiles/mobileconfig.ts:41-47`).
- **Account QPS limit is shared across the whole account.** Every account gets one shared rate-limit bucket `@<acct>` (default 150 QPS, `core/accounts/lifecycle.ts:93`, `server/dnsdist/dnsdist.conf:642-647`). If one account holds 10 customer companies, a traffic flood at Customer A starves Customers B–J. Meanwhile, the user rate limit applies per `acct/user/profile` key (`server/dnsdist/dnsdist.conf:634-641`), so a customer company placed at `User` has no company-wide QPS cap of its own.
- **Quotas and usage totals sit at Account level.** User and profile limits are enforced per account (`core/accounts/lifecycle.ts:90-91`, `core/profiles/lifecycle.ts:183-195`). `getUsage` sums daily queries and blocks per account (`core/dnsdist/usage.ts:77-121`). Putting 10 companies in one account mixes all their totals and quotas together, which also clashes with the planned per-company privacy view (`docs/plans/roadmap.md:282-283`, `docs/plans/legal-checklist.md:90`).
- **Debug logs, stats, and threat toggles sit at User level.** `set-stats` and `set-threats` toggle every profile of one `(acct, user)` pair at once (`core/users/lifecycle.ts:210-281`, `core/store/tables/users.ts:204-228`). `debug-user` logs all queries for one `(acct, user)` into one 5,000-line file (`server/dnsdist/dnsdist.conf:101,108-155`). If `User` is a 50-person company, turning on debug logs all 50 people at once.

### 2. What already scales well for MSPs

- **Constant-time DNS lookups and no user ceiling.** `dnsdist` looks up profiles in `users.cdb` (`server/dnsdist/dnsdist.conf:51-53`). The old 8,382-user ECS address limit was removed at stage C2-2 (`docs/ki/server/02-profiles-and-filtering.md:58,68`). A CDB file supports up to 4 GiB (`core/cdb/write.ts:77,213`). Storage stays small at MSP scale too: every profile record embeds the 82 global allow rules (`core/lists/custom/nxd-whitelist.txt`) and is stored under two keys — the SNI and the `u/` alias (`core/users/users-cdb.ts:151-159`) — so 10,000 profiles take tens of megabytes before customer own-rules are added, still far below the cap.
- **No name collisions between companies.** The `users` table keys on the `(acct, user)` pair (`core/store/tables/users.ts:12-33`), so Company A and Company B can both have a user named `mikko` or `office`.
- **Clean horizontal scaling design.** DNS nodes are read-only consumers of the versioned CDB bundle (target architecture stage D, `docs/plans/roadmap.md:53-54,79`).
- **API auth is not built yet.** `api/` currently has only 4 unauthenticated read routes under `/accounts/:accountId/...` (`api/routes/userRoutes.ts:14-80`, `commands/api/api-ctl.ts:41-83`). Adding partner scoping now costs far less than retrofitting it later.
- **Roadmap already aligns with this.** An earlier decision note already chose an optional `partner` level above `account` (`docs/plans/roadmap.md:233,288`), but it has not been added to `core/store/` or `api/` yet.

### 3. Real gaps that block MSP / office deployment today

- **No partner link and unique-email lock on accounts.** `accounts` has only `id`, `contact`, `max_users`, `max_profiles` (`core/store/tables/accounts.ts:8-17`) — no `partner_id` and no human-readable company name. `addAccount` rejects a duplicate `contact` email across accounts (`core/accounts/lifecycle.ts:81-85`), so one MSP cannot even register 10 customer accounts under its own email today.
- **Strict per-IP limits may break shared office NATs.** `dnsdist` defaults to **50 QPS per source IP** (`server/dnsdist/dnsdist.conf:373-378`), and the firewall drops traffic above **200 concurrent connections** or **120 new connections/minute** per IPv4 address / IPv6 `/64` (`server/ufw/before.rules:24-28`, `server/ufw/before6.rules:20-24`). A 20–50 person office sharing one public IP can hit these limits during normal morning logins or Wi-Fi reconnects.
- **Hybrid-only TLS on `:443` blocks older DoH clients and `.mobileconfig` downloads.** Caddy requires TLS 1.3 with `x25519mlkem768` only on its HTTPS sites (`server/caddy/Caddyfile:28-31,56-57,91-93,102-104`). iOS profiles use DoH (`DNSProtocol HTTPS`, `core/profiles/mobileconfig.ts:73`), so older iOS/macOS, Windows, or browser versions without that post-quantum group fail both DNS queries and `.mobileconfig` downloads. Android "Private DNS" is not affected: it uses DoT on `:853`, where Caddy only proxies the TLS stream to dnsdist (`server/caddy/Caddyfile:14-23`) and dnsdist sets `minTLSVersion tls1.3` with no curve restriction (`server/dnsdist/dnsdist.conf:730-731`). Restricting DoT curves needs dnsdist ≥2.2.0 (`docs/plans/client-inventory.md:36`) — a separate, later question. Android browsers or apps that use DoH on `:443` are affected like other DoH clients.
- **Slow one-by-one provisioning.** Every `writeStore` rebuilds the whole `users.cdb` + `config.cdb` (`core/store/publish.ts:319-336`), and every `addProfile` waits 4 seconds plus live probes (`core/profiles/lifecycle.ts:240-266`). Because `addUser` creates both `default` and `none` (`core/users/lifecycle.ts:85,127`), adding one employee takes ~8+ seconds and also creates an unfiltered `none` endpoint that a business usually does not want. Adding 50 employees takes ~7 minutes.
- **Large-scale `statkeys` parsing in shared Lua.** `config.cdb` packs every stats-on profile key into one comma-separated string (`core/store/publish.ts:99-105`), which `dnsdist` parses inside shared Lua every 3 seconds (`debugExpire`) and every 60 seconds (`writeDay`) (`server/dnsdist/dnsdist.conf:139-147,175-186,210-212,247-250`). Fine for hundreds of profiles; may become a bottleneck at tens of thousands (not load-tested).
- **Single home server and short name limits.** The service still runs on one 2 GB home netbook on home broadband (`docs/ki/server/01-architecture-and-flow.md:23`, `docs/plans/legal-checklist.md:18,54`), with no Windows/Android MDM installer yet. Account and user IDs are limited to 16 lowercase letters/digits (`core/pure/validate.ts:7-9`), with no display-name field.

## Options

### 1. Keep as is

- Leave the data model at `Account → User → Profile` with no `partner` table.
- **Cost:** Zero code now.
- **Risk:** High if you put IT company = Account and employee = Profile (blocklists silently stop working, companies share one QPS bucket, quotas and stats mix together). Medium if you instead make one separate Account per customer company manually: `addAccount` blocks reusing the IT company's email (`core/accounts/lifecycle.ts:81-85`), there is no link grouping an MSP's customers in the database, and API v1 auth would be built without partner roles and have to be reworked later.
- **Makes easier:** Fastest path only for a tiny manual pilot (1–3 companies via CLI) if you work around the unique email check with email aliases.

### 2. Add a thin `partner` layer now, defer heavy scaling to VPS/pilot (recommended)

- Keep `Account = customer company`, `User = employee or device group` (e.g. `matti` for per-person setup, or `office` for one shared MDM profile), and `Profile = filter policy` (`default`, `threat`, `ads`, `kids`, `none`).
- Add a minimal `partners` table (`id`, `name`, `contact`) and a nullable `partner_id` (plus optional display `name`) on `accounts`. Direct and home accounts keep `partner_id = NULL` and work unchanged.
- Relax the global unique-email rule on `accounts.contact` so an MSP can manage multiple customer accounts under one contact email.
- Design API v1 auth and `api-ctl` authorization once with two scopes from day one: `partner_admin` (sees and manages accounts with matching `partner_id`) and `account_admin` (sees and manages its own account only).
- Optionally allow `add-user` to skip creating the unfiltered `none` profile when not needed.
- Defer heavy changes until the VPS move or pilot feedback: office NAT IP limits, `:443` TLS curve compatibility, fast bulk provisioning, partner-level own-domain rules, replacing `statkeys`, partner UI panel, MDM packages, and second HA node.
- **Cost:** Low. One small SQLite schema update, small CLI/core additions, and designing API v1 auth right the first time. Zero changes to `users.cdb` binary format or `dnsdist.conf`.
- **Risk:** Low. Live DNS serving is untouched. Each customer company stays cleanly isolated (own QPS pool, quotas, own-domain rules, daily totals, and easy to detach if a company switches IT providers).
- **Makes easier:** Selling to MSPs works cleanly for both per-employee profiles and shared company-wide MDM profiles without rewriting API auth or migrating customer accounts later.

### 3. Full MSP and scaling build now

- Build everything up front: `partners` table, separate profile names from filter policies (so a profile can be named after an employee/device with a `policy` column), partner-level own-domains, fast bulk provisioning without the 4 s sleep, replacing `statkeys`, office NAT/TLS adjustments, and the partner admin panel before piloting with any IT company.
- **Cost:** High. Touches `core/store/`, `core/cdb/records.ts` (record v2), `server/dnsdist/dnsdist.conf`, `core/profiles/lifecycle.ts`, `core/users/own-domains.ts`, `api/`, and `clients/`.
- **Risk:** High. Heavy engineering before any MSP has tested or agreed to buy the service; risks building features (such as partner-wide domain overrides or per-device profile names) that real MSPs may not need, and delays getting a live pilot out.
- **Makes easier:** Supports very large MSPs (thousands of seats, bulk CSV/MDM onboarding) on day one without a second pass.

## Recommendation: option 2

Option 2 fixes the one thing that is expensive to change later — the database ownership hierarchy and API authorization boundary — while leaving the already-working DNS engine untouched.

Why `Partner → Account (Company) → User (Employee or Group) → Profile (Policy)` fits `nxd`:

1. **Profiles stay filter policies.** Every existing rule (`PROFILE_CATEGORY_SETS`, `INHERIT_ALLOW_PROFILES`, SafeSearch, `why`, `inspect`) keeps working with zero changes to `dnsdist.conf` or `users.cdb`.
2. **Every customer company is isolated.** Each company gets its own QPS pool (`@<company>`), own seat quotas (`max_users`, `max_profiles`), own allow/deny rules (up to 200 allow + 200 deny), and own company-level usage totals (`getUsage`).
3. **Supports both MSP rollout styles.** An IT company that pushes one shared DNS profile to all 30 laptops via Intune/Jamf creates one `User` (e.g. `office`) with `default`. An IT company that wants per-employee credentials (so a lost laptop can be rotated alone) creates one `User` per employee under that company's `Account`.
4. **Easy customer offboarding.** If a customer company leaves the IT provider or buys direct, only `accounts.partner_id` changes — installed DoH/DoT credentials keep working without re-enrolling any device.
5. **No wasted work before pilot feedback.** Tuning office NAT limits, relaxing `:443` hybrid-only TLS for corporate devices, and running a load test belong right before the first external pilot on VPS (roadmap item 8), not before API v1.

## Open questions for the owner

1. **Hierarchy model:** Confirm option 2 (`Partner → Account (company) → User (employee or group) → Profile (policy)`) instead of squeezing IT companies into `Account`?
2. **Account contact email:** Allow multiple customer accounts under the same partner to share one contact email (or drop global uniqueness on `accounts.contact` completely)?
3. **Unfiltered `none` profile:** Should `add-user` still create `none` by default, or make it optional so business employees only get the filtered policy they need?
4. **Corporate device TLS compatibility:** Before the first external MSP pilot (VPS phase), should `:443` allow classical TLS 1.3 key exchange (`x25519` alongside `x25519mlkem768`) so older Windows/iOS corporate devices that use DoH or `.mobileconfig` can connect? (Android Private DNS uses DoT `:853` — a separate dnsdist ≥2.2.0 question.)
5. **White-labeling:** For early MSP pilots, is `nxd.fi` branding acceptable in the `.mobileconfig` title (`core/profiles/mobileconfig.ts:46`) and DoH/DoT hostname (`*.dns.nxd.fi`), or do IT partners expect their own brand name?

## Could not be verified

- **Real QPS and memory ceiling of `dnsdist` shared Lua and `statkeys`:** Read from `server/dnsdist/dnsdist.conf` only; never load-tested with hundreds or thousands of active profiles. Check during the roadmap item 8 rehearsal VPS load test.
- **Exact office NAT traffic profile:** Whether a 20–50 person office actually hits the 50 QPS IP limit (`dnsdist.conf:373`) or 120 new conn/min firewall limit (`server/ufw/before.rules:25`) depends on client OS connection reuse and burst behavior; not measured on live office traffic.
- **Which Finnish MSPs prefer per-company shared profiles vs per-employee profiles, and whether they need partner-wide own-domain rules:** Product question to validate during the roadmap Phase 0 feedback round with real IT companies.
- **Exact corporate device failure rate under `:443` hybrid-only `x25519mlkem768`:** Only the owner's own devices were inventoried (`docs/plans/client-inventory.md`); typical corporate Windows 10/11 and Android fleets were not tested.

## Roadmap follow-up

Done 2026-12-09 (`b44ca46`): option 2's data layer is implemented — `partners` table + nullable `accounts.partner_id` (first `openStore` migration), contact email unique per partner scope, commands `add-partner`/`del-partner`/`set-partner`/`show-partners`, partner shown in `show-account(s)`. The owner's adjustments also landed ahead of the VPS phase: `none` removed (`add-user` creates only `default`; the name is reserved), dnsdist per-IP default 300 qps with stored `ip 300`, ufw 500 concurrent / 300 new per minute (v4+v6), and `:443` accepts `x25519mlkem768 x25519 secp256r1` (hybrid first). Still open: the API v1 roles `partner_admin`/`account_admin` (designed in `docs/plans/api-v1.md`, not built), white-labeling (question 5), and the deferred VPS-phase items (bulk provisioning, `statkeys`, partner panel, MDM, HA).

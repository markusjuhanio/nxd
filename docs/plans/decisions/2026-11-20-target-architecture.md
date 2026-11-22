# Decision: target architecture — SQLite control plane, CDB bundle, read-only DNS nodes, Pi-hole removed

Date: 2026-11-20. Report only — nothing was changed. Reviewed, moved into place and decided 2026-11-20: option 3 without the shadow run (see below).

**In short:** option 3 was decided (2026-11-20) without the shadow run, in stages: A builds the new data path while Pi-hole still serves, a one-off compare script checks the new CDB decision against Pi-hole before the switch, C switches dnsdist to block and removes Pi-hole, and D (remote nodes) is built under roadmap item 7. Reason (owner): two users at home — the compare script and the owner tests give the shadow run's safety without its runtime code or a waiting week. The analysis below (the shadow-run variant of option 3) is kept as written; the decided stages are under "Moving off Pi-hole". The design holds up against the dnsdist 2.1 source, with four corrections to the roadmap text: (1) a block-list lookup stops at the first, most specific match, so "exact name" entries and "name and everything below" entries need two lookups; (2) per-thread Lua cannot read the CDB files, so lookups run as native rules and hand their results to the Lua step; (3) the automatic CDB reload never loads an older file, so a rollback needs an explicit reload; (4) the categories must cover more than `threat` and `ads`. Rate limits and counters stay in one short shared Lua step at first; the load test (before the VPS move, item 7) decides whether that step must move. Caddy keeps DoH; decided again at the item 7 load balancer. Home LAN and VPN: option (b) — the router hands out mini as the DNS server and takes DHCP back.

Decided with it (owner, 2026-11-20): stage A = the `lists`/`own_domains` tables, the fetcher, the generator, the CDB reader, `why` and `inspect` on the CDB files, plus a small dnsdist test config that confirms the first-match suffix lookup, the explicit reload of an older file and a bad file turning into misses; before stage C a one-off compare script asks a sample of names from every list plus all own rules from Pi-hole directly and from the new CDB decision for each profile — every difference explained (or fixed) before the switch, because it catches missed blocks that nobody notices in use; stage C stops Pi-hole but keeps it installed until the owner tests pass (one scheduled list update, one nightly backup, one midnight stats rollover on the new path), then removes Pi-hole, ECS and the Pi-hole code in the same stage; stage D = remote nodes under roadmap item 7. Pi-hole UI admin rules move into SQLite as service-wide rules with their reasons. Category set per domain; only `threat` hits logged. List updates stay at 4 times a day plus manual runs. Verified on mini: dnsdist 2.1.3, features include `cdb` and `lmdb`.

Terms used below:

- **CDB** ("constant database"): one read-only file of key → value pairs. It is built in one go and never edited; dnsdist looks keys up in it directly (`newCDBKVStore`).
- **Control plane:** the machine that holds SQLite and builds the files. **Node:** a machine that runs dnsdist + unbound and only reads the files.
- **Bundle:** one version of all files dnsdist needs (`blocklist.cdb`, `users.cdb`, a small config file).
- **Shared Lua state:** the one Lua state of today's `dnsdist.conf`. All threads take turns in it (one lock). **Per-thread Lua (FFI):** one Lua state per dnsdist thread, without that lock, but also without the shared variables.

## Question

How should the roadmap 2b target be built: bundle format and switch, CDB keys and update cycle, the state that must be shared across threads (rate limits, counters, debug log), the move off Pi-hole, and whether DoH goes straight to dnsdist?

## Current state

**One query today** (repo-verified):

- Caddy takes DoH on 443. It checks the path `^/dns-[0-9a-f]+$`, rewrites it to `/dns-query`, keeps the original in `X-Orig-Path` and passes it to dnsdist over h2c + PROXY v2 (`server/caddy/Caddyfile:40-56`). For DoT, Caddy only routes the TLS stream by SNI; dnsdist ends the TLS itself (`Caddyfile:13-22`, `server/dnsdist/dnsdist.conf:244`). The public page and the profile downloads share the name `dns.nxd.fi` with DoH (`Caddyfile:25,57-67`).
- dnsdist does everything in **one shared-Lua action per query** (`dnsdist.conf:199-226`): it finds the profile by path or SNI in `users.lua`, checks the user and account token buckets (`:168-177,209-216`), adds the profile's ECS address (`:217`), and answers kids SafeSearch names itself (`:220-224`). The per-IP limit is a native rule (`:93-94,179`). A shared-Lua response action counts every answer per profile and logs debug lines (`:230-241`). Blocked = Pi-hole's `0.0.0.0` / `::` answer (`:132-143`).
- dnsdist forwards everything to Pi-hole (`dnsdist.conf:10`). Pi-hole maps the ECS address to a group, applies allow → deny → gravity, checks CNAME targets in the answer, and forwards clean names to unbound `127.0.0.1:5335` (`docs/ki/server/01-architecture-and-flow.md:74-80`).
- Data files reach dnsdist by text compare every ~3 s (`dnsdist.conf:18-31,148-156`). They are generated from SQLite since roadmap 2 (`core/store/render.ts`, `core/store/publish.ts:42`).

**What Pi-hole does besides blocking** (repo-verified; every item must go somewhere):

- **Home DHCP** for the LAN, with the router's DHCP off (`docs/ki/server/01-architecture-and-flow.md:25,38`).
- **LAN DNS** on `192.168.0.99:53` and **VPN DNS** for WireGuard clients, both filtered as `Default` (`01-architecture-and-flow.md:37,120-122`).
- **Per-device LAN rules** through Pi-hole MAC clients, for example a TV box (`01-architecture-and-flow.md:121`).
- **Host names** `mini`, `pi.hole`, `*.lan` → `192.168.0.99` (`server/pihole/settings:8-12`).
- **Answer cache**, 65,536 entries (`server/pihole/settings:7`).
- **Own domains** (`allow-domain`/`deny-domain`) as Pi-hole groups per profile, user and account. Rules are exact or "name and below". **An allow at any level beats every deny** (`docs/ki/server/02-profiles-and-filtering.md:121-128`). These are 400 lines of direct SQL on `gravity.db` (`core/pihole/own-domains.ts`).
- **Admin rules** made in the Pi-hole UI. They are kept only in Pi-hole and its Teleporter backup (`02-profiles-and-filtering.md:127`, `core/system/backup-infra.ts:2-3`).
- **List download** 4 times a day (`server/cron/nxd:8`): 12 lists in 5 profile mixes (`02-profiles-and-filtering.md:80-107`) plus three own lists (`server/lists/fi-*.txt`), about 2.5 million distinct names (`docs/manual/02-reference.md:289`, 2026-11-07).
- **Mixed list syntax:** `||domain^` blocks the name and everything below it, a plain name blocks only that name (`02-profiles-and-filtering.md:119`, `server/lists/fi-ads.txt:3`).

**Code that depends on Pi-hole or ECS:** 42 files in `core/`, `commands/` and `server/` name Pi-hole or gravity, and 36 test files do (grep this session). The Pi-hole-only modules plus `why`, the gravity check, `who-ecs` and `sync-pihole-clients` come to 1,211 lines. `why` reads the Pi-hole API and database (`core/checks/why.ts:1-9`). `check` watches `pihole-FTL` and gravity age (`core/checks/check.ts:141,438-439`). The ECS address is a column in `profiles` (`core/store/db.ts:37-47`).

**What dnsdist 2.1 can do here** (read this session from the `rel/dnsdist-2.1.x` source and docs; not tested):

- CDB lookups are native rules. `KeyValueStoreLookupAction` writes the value it finds into a tag and lets the next rules run (`docs/reference/actions.rst:193-207`). The key can be the exact query name, each parent name in turn, or the value of a tag (`docs/reference/kvs.rst`).
- **A suffix lookup stops at the first match**, starting from the full name (`dnsdist-actions-factory.cc:2276-2284`). Names are lowercased before the lookup (`dnsdist-kvs.cc:60`, `dnsdist-kvs.hh:75`).
- **Each CDB file has its own lock around every lookup** (`dnsdist-kvs.hh` `LockGuarded<…> d_cdb`, `dnsdist-kvs.cc` `getValue`). So it is not the Lua lock, but it is not lock-free either.
- **Automatic reload happens only when the file is newer** than the loaded one, checked to the second (`dnsdist-kvs.cc:238`). `reload()` from Lua reloads whatever is there (`dnsdist-kvs.cc:214-219`).
- **A bad file makes lookups miss.** If opening fails, the error is caught and the lookup answers "not found" (`dnsdist-kvs.cc` `getValue` catch block). A broken `blocklist.cdb` would let names through unblocked, without a crash.
- Per-thread Lua (`LuaFFIPerThreadAction`) has no shared variables (`actions.rst:304-314`). The FFI functions can read headers, SNI and the query name, and read and set tags (`dnsdist-lua-ffi-interface.h:68,94-107,118`). **They have no CDB lookup.** They can bump shared dnsdist counters ("custom metrics", `ffi-interface.h:264-269`). Those can be declared at any time since 1.8.1, but names allow only lowercase letters, digits and dashes, and labels only reach Prometheus (`docs/reference/custommetrics.rst`).
- Only the shared Lua state runs `maintenance()`, once a second (`docs/advanced/tuning.rst`, "Performance Tuning").
- **Each `addDOHLocal` is one thread** (tuning doc). Today all DoH from Caddy goes through one listener (`dnsdist.conf:243`), so DoH uses one dnsdist thread.

## Options

Moving blocking into unbound is left out. Per-profile rules in unbound need the client's address, which brings the ECS-style mapping back. Holding the 2.5 M names in dnsdist memory as Lua or name-set tables is left out too. The roadmap already rules out large per-thread copies, and a reload would rebuild the whole set.

### 1. Keep Pi-hole

- Cost: none now. For the second node: Pi-hole on every node, with `gravity.db` groups, clients and own domains copied to each node and kept in step.
- Risk: grows with every node. `gravity.db` is a live database that Pi-hole writes itself, not a read-only file. Copying it is the hard sync the target avoids. The ECS range stays the user limit, about 8,000 users; it can be widened (`docs/manual/02-reference.md:250-252`). `why` keeps a second view of the rules (the Pi-hole API).
- Makes easier: nothing changes for the home LAN, the VPN or the TV box.

### 2. Target architecture, switched in one go

- Build fetcher, generator, CDB reader, new `dnsdist.conf`, SQLite tables for lists and own domains; then one deploy moves blocking from Pi-hole to dnsdist and removes ECS.
- Cost: medium–high (see the work list under option 3; it is the same code without the shadow step).
- Risk: high. The differences between Pi-hole and the new rules show up only after the switch: "exact" vs "and below" handling, CNAME checks, list parsing, allow-beats-deny across levels. Users notice them as wrong blocks or misses. Going back after ECS is gone means restoring ECS too.
- Makes easier: shortest calendar time.

### 3. Target architecture in stages, with a shadow run (recommended)

- Same end state as option 2, in four steps (details under Recommendation): (A) new data and tools while Pi-hole still serves; (B) shadow run — dnsdist computes its own decision, still forwards to Pi-hole, and counts where the two disagree; (C) switch and remove Pi-hole and ECS; (D) remote nodes in roadmap item 7.
- Cost: option 2 plus a small temporary compare step and a week or so of shadow running. The compare reuses today's block detection (`dnsdist.conf:132-143`).
- Risk: low–medium. Before step C, going back = deploying the previous commit. Disagreements are found on real traffic as counts, before any user sees them.
- Makes easier: the load test and memory measurements run during step B on the real lists, before anything depends on them.

## Recommendation: option 3

The target removes the two things that make more nodes hard: a mutable Pi-hole database on each node, and the ECS mapping. It keeps the parts that already work: SQLite as the only writer, generated files, atomic replace. Option 2 has the same end state, but its risk sits in behavior details that can only be compared on real traffic. Option 3 compares them first, for little extra code.

The sub-decisions the roadmap asks for:

### Bundle format and switch

- Each version is a folder: `/var/lib/nxd/bundle/<version>/` with `blocklist.cdb`, `users.cdb`, `config.cdb` (SafeSearch addresses, the `_ip` limit) and `MANIFEST` (version number + SHA-256 of each file). Files that did not change are hard links to the previous version. A `current` symlink points to the active folder and is switched with one rename. Keep the last 3 versions.
- dnsdist opens `current/<file>` with automatic refresh **off** (`refreshDelay` 0). `maintenance()` reads `current/MANIFEST` once a second. When the version changes, it calls `reload()` on every store in one go and writes the loaded version to `/run/dnsdist/bundle.version`. Reason: the automatic check skips an older file (`dnsdist-kvs.cc:238`), so a rollback would never load. A single trigger also loads all files of a version together.
- **Nothing is switched before it is checked.** The writer (control plane) and the puller (node) both check every file's SHA-256 and open it with the TypeScript CDB reader (count + a few known keys). Reason: a bad file makes every lookup miss without an error (see Current state).
- Home = both roles: the generator writes the folder locally; no transfer step.
- Remote nodes (step D): a node pulls over WireGuard with rsync over SSH. Its key is restricted to reading the bundle and writing only its own folder `/var/lib/nxd/nodes/<host>/`, where it puts `bundle.version`, daily stats and threat hits. `check` on the control plane compares each node's version with the newest and warns when a node lags.

### CDB keys and values

- **`blocklist.cdb`:** key = the name in DNS wire format, lowercase (dnsdist lowercases the query, `dnsdist-kvs.cc:60`). Value = two category sets: "this name only" and "this name and below". The generator copies each parent's "and below" set down into every listed child name. This is needed because the lookup stops at the first match. Example: `example.com` is listed as "and below" for `ads` and `ads.example.com` is listed as "this name only" for `threat`. A query for `x.ads.example.com` finds `ads.example.com` first and stops, so that entry must already carry `example.com`'s `ads`.
- **Two native lookups per query:** exact name → tag `bx`; then parent names → tag `bs`. If `bx` is set, the block set is both of its sets. Otherwise it is the "and below" set from `bs`. One lookup alone cannot tell whether it hit the name itself or a parent.
- **Categories as a set, not one per domain.** Today's profile mixes need at least `ads`, `threat`, `dyndns`, `adult`, `gambling`, `nosafesearch`, `bypass`, `piracy` (`02-profiles-and-filtering.md:94-107`). A name on both an ads list and a threat list keeps both. Otherwise the `ads` profile would miss it. Logging follows the `threat` category only.
- **`users.cdb`:** key = `/dns-<hex>` (DoH path) or `<hex>.dns.nxd.fi` (DoT name); the two shapes cannot collide. Value = one profile record: user, profile, account, profile number, category set, user and account limits, stats on/off, debug expiry, and the profile's **own domains already merged** from the profile, user and account levels, with allow beating deny as today (`02-profiles-and-filtering.md:128`). A separate own-domains file keyed by name would run into the same first-match problem across customers. Inside the record, each profile only sees its own rules.
- Wire format and the exact field layout are for the plan. The TypeScript reader used by `why` and the new `inspect` must use the same code as the generator, so the two cannot read a file differently.

### Rules per query in dnsdist

1. Per-IP limit — native, as today (`dnsdist.conf:93-94,179`).
2. Per-thread FFI: read `X-Orig-Path` (DoH) or SNI (DoT) → tag.
3. Native: `users.cdb` lookup by that tag; `blocklist.cdb` exact + parent lookups.
4. Per-thread FFI: unknown profile → REFUSED; SafeSearch for kids; own allow/deny; category check → decision tags. The record is parsed once and cached per thread.
5. **Shared Lua, kept short:** user and account token buckets, daily counters, limit-hit counters; debug-log line only for users in debug mode; threat-hit line only for threat blocks.
6. Blocked → `0.0.0.0` / `::` as today (`01-architecture-and-flow.md:79`). Allowed → unbound `127.0.0.1:5335`, no ECS.
7. Response: CNAME check in shared Lua, only for answers that contain a CNAME (`RecordsTypeCountRule`, `docs/reference/selectors.rst:329`). Each target is looked up with `lookupSuffix` from Lua. This keeps Pi-hole's CNAME blocking (`01-architecture-and-flow.md:77`). It must be shared Lua because per-thread Lua has no store lookups.

### State shared across threads

- **Rate limits, daily counts, limit hits: one shared-Lua step (step 5), reusing today's bucket and counter code** (`dnsdist.conf:124-129,145-177`). It is exact, because there is one state, and it still writes the same stats files from `maintenance()`. What leaves the lock is everything else: the record parsing, the own-domain match and the category check.
- **Per-thread counters summed: rejected for rate limits.** One user's devices land on different threads, so each thread's bucket lets the full limit through, and the user gets up to N times the limit. Per-thread states also have no `maintenance()` to write files.
- **Fallback if the load test shows the lock as the limit:** move counters and buckets to dnsdist custom metrics (atomic, usable from per-thread FFI). Metric names would be the profile number (`nxd-q-<n>`), because names allow only lowercase letters, digits and dashes. A one-second window would replace the bucket, with `maintenance()` noting each counter's value at every second. This is more code and many metrics; build it only when a measurement asks for it.
- Debug and threat lines are rare. They run in shared Lua behind a tag check, so the lock cost is negligible.

### Update cycle

- `users.cdb` + `config.cdb`: rebuilt inside the same store transaction as today's Lua publish (`core/store/publish.ts`). A new version is live at home within about 1 s (today about 3 s); on nodes it is live after the poll interval (suggestion: 10 s).
- `blocklist.cdb`: lists fetched 4 times a day as now (`server/cron/nxd:8`). A list that fails to download, or comes back much smaller than last time, keeps its last good copy and is flagged in SQLite (URL, category, last success, name count, last error — roadmap 2b). `check` shows the status, as it does for gravity age today.
- **Memory:** the generator streams instead of holding 2.5 M names in Node memory: normalize → disk sort → merge → CDB writer. Sorting by reversed name puts parents right before their children, which makes the "copy the parent's set down" step a simple pass. mini has about 2 GB RAM (`01-architecture-and-flow.md:20`).
- Size estimate, **calculated, not measured:** a CDB record costs 24 bytes plus key and value. 2.5 M names × about 45–55 bytes ≈ 110–140 MB for `blocklist.cdb`. It is read through the page cache, and two versions are briefly open during a switch.

### Moving off Pi-hole (stages)

- **A — while Pi-hole serves:** new SQLite tables `lists` and `own_domains` (level, target, name, exact or "and below", allow or deny, comment). An import from `gravity.db`: own rules (comment `own`) and admin rules (other comments, each keeps its reason). From then on, the domain commands write SQLite and Pi-hole (Pi-hole stays the one that blocks). Fetcher, generator, CDB reader; `why` and the new `inspect` read the CDB files. A small dnsdist test config confirms the three behaviors the design relies on: the first-match suffix lookup, the explicit reload of an older file and a bad file turning into misses.
- **Compare script — before C (decided; replaces the draft's shadow run):** a one-off script asks a sample of names from every list plus all own rules from Pi-hole directly and from the new CDB decision for each profile. Every difference is explained (or fixed) before the switch — it catches missed blocks, which nobody notices in use.
- **C — switch and removal:** dnsdist blocks and forwards to unbound; Pi-hole is stopped but stays installed until the owner tests pass — one scheduled list update, one nightly backup and the midnight stats rollover on the new path. (Owner 2026-11-21: the test window is a few hours — the scheduled jobs are run manually, not waited for. Split into C1 switch + C2 removal, recorded in the roadmap.) Home LAN and VPN DNS move as decided (question 2 → option b; the router takes over DHCP and hands out mini's reserved `192.168.0.99` as DNS before Pi-hole's DHCP stops). Then, in the same stage, removal: `core/pihole/*`, the gravity check, `sync-pihole-clients`, `who-ecs`, the ECS column and allocation, Teleporter in backups and `restore-test`, Pi-hole in `update-check` and `check`, `server/pihole/settings`, the `pihole -g` cron line. Owner docs change with it.
- **D — remote nodes:** pull + node status, built under roadmap item 7 with the second node.

### DoH: keep Caddy in front for now

- dnsdist already ends DoT itself. Moving DoH too needs port 443 on an address where the public page and profile downloads also live under `dns.nxd.fi` (`Caddyfile:25,57-67`). So it needs a new name or address, and current profiles carry the old DoH URL. Caddy also gives the silent drop for unknown paths and HTTP/3.
- Cost of keeping it: one hop and Caddy's CPU per query, which the load test measures. One DoH listener is one dnsdist thread, so the load test should also try two or more DoH listeners behind Caddy.
- Decide again with the roadmap item 7 load-balancer choice. With TCP passthrough, ending DoH in dnsdist may become the simpler path.

### Measurements (decided timing)

Right after the switch at home: dnsdist memory with the full bundle; time per query with the two blocklist lookups; the time spent waiting on the shared-Lua lock and on the CDB lock; how many answers contain a CNAME. The generator's run time, peak memory and file size are measured in stage A. The load test — queries per second and parallel DoH/DoT connections on 2–4 vCPU (dnsperf or flamethrower) — runs before the VPS move (roadmap item 7). These numbers decide the shared-state fallback, the DoH listener count and whether a dnsdist packet cache is needed (Pi-hole's cache goes away; unbound keeps its own, `server/unbound/performance.conf`).

## Open questions for the owner

1. **Option:** 1 (keep Pi-hole), 2 (switch in one go) or 3 (stages with a shadow run)? Recommendation: **3**. **Decided (2026-11-20): 3 without the shadow run** — stages A/C/D plus the one-off compare script before C (see "Moving off Pi-hole"). Reason: two users at home; the compare script and the owner tests give the shadow run's safety without its runtime code or a waiting week.
2. **Home LAN and VPN after Pi-hole.** Pi-hole now gives the home DHCP, LAN DNS and VPN DNS, and the TV-box rules. Choices: (a) router DHCP and the router's own DNS, unfiltered — your item 7.5 decision, just done earlier; (b) router DHCP that hands out mini as DNS, with dnsdist answering the LAN and VPN on port 53 using one fixed profile per address range — filtered, same rules as everything else; (c) keep a DHCP-only service on mini. Recommendation: **(b) if the router can set the DNS server it hands out, otherwise (a)**. Devices that need filtering away from home already use DoH/DoT profiles. **Decided (2026-11-20): (b)** — the router hands out mini as the DNS server and takes DHCP back; mini's `192.168.0.99` is reserved in the router (or set static on mini) before Pi-hole's DHCP stops. The router DHCP change is part of stage C.
3. **Pi-hole admin rules** (made in the UI): move them into SQLite as service-wide rules, each with its reason, and stop using the Pi-hole UI? Recommendation: **yes** — after the switch there is no Pi-hole UI. **Decided (2026-11-20): yes.**
4. **Categories:** a name keeps every category from every list it is on, and only `threat` hits are logged? Recommendation: **yes** (see CDB keys). **Decided (2026-11-20): yes** — a category set per domain; only `threat` hits are logged.
5. **DoH:** keep Caddy in front now and decide again at the item 7 load-balancer choice? Recommendation: **yes**. **Decided (2026-11-20): yes** — Caddy keeps DoH; decide again at the item 7 load balancer.

## Could not be verified

- ~~That the dnsdist package on mini includes CDB support~~ — verified 2026-11-20: dnsdist 2.1.3 on mini, features include `cdb` and `lmdb` (owner output).
- Everything measured: memory, lookup times, lock waits, queries per second, the generator's time and memory. The CDB size is arithmetic from the format (24 bytes + key + value per record) with an assumed average name length.
- Which syntax each list on mini uses (`||domain^` or plain names). It decides how many names are "and below". This needs the list URLs from `gravity.db` on mini.
- Pi-hole's exact matching (exact vs "and below", CNAME checks). It comes from the KI text (`02-profiles-and-filtering.md:111-119`, `01-architecture-and-flow.md:77`), not a test. The compare script before stage C measures it.
- How many admin rules exist in the Pi-hole UI on mini.
- ~~Whether the home router can set the DNS server it hands out by DHCP~~ — answered 2026-11-20: yes, option (b) confirmed; `192.168.0.99` is reserved in the router (or set static on mini) before Pi-hole's DHCP stops.
- dnsdist behavior comes from reading the 2.1 source and docs, not from running it: first-match suffix lookup, the per-file lock, newer-only reload, a failed open becoming "not found", no CDB lookups from per-thread FFI. A small dnsdist test config in stage A should confirm the first-match, reload and bad-file cases before anything relies on them.
- Whether the standard Lua `io` library exists in the per-thread Lua state. The design does not need it (all file writes stay in shared Lua).
- `rrsync` (restricted rsync over SSH) for the node key on Debian 13 — not checked; any restricted SSH command does the same job.
- Caddy layer4 routing of HTTP/3 (QUIC) by name — only relevant if DoH moves to dnsdist later.

## Seen on the way (not part of this decision)

- Roadmap 2b said "CDB lookups run without the Lua lock". That is true, but each CDB file has its own lock around every lookup, taken once per label in a suffix lookup (`dnsdist-kvs.hh`, `dnsdist-kvs.cc` `getValue`). Fixed in the roadmap text when this file was moved into place (2026-11-20); it belongs in the load test.
- Roadmap 2b said ECS user numbers are "never reused". `nextUserEcsXY` takes the highest number + 1 (`core/pure/model.ts:89-100`), so deleting the newest user frees its number again. Fixed in the roadmap text (2026-11-20); it does not matter once ECS goes.
- All DoH from Caddy goes through one dnsdist DoH listener, which is one thread (`dnsdist.conf:243`, tuning doc). This limits DoH throughput today, with or without the new design.

## Roadmap follow-up — done 2026-11-20

Done when this file was moved into place: item 2b in `docs/plans/roadmap.md` links this decision, records the owner's answers and lists stage A, the compare script and stage C as Planned tasks on the default worker; stage D sits under item 7 ("Roles, sync and stats"). Item 2b text updated: "one category per domain" became "category set per domain", the two-lookup and explicit-reload points were added, and the ECS "numbers never reused" claim was corrected (deleting the newest user frees its number). Item 7.5 is decided by the LAN answer — the router DHCP change moved to stage C.

## Addendum — roadmap item 4f (2026-11-22)

The "DoH: keep Caddy in front for now" section above is superseded: DoH now terminates at dnsdist. dnsdist listens on `0.0.0.0:8443` with `addDOHLocal` accepting only `/dns-query`, and the DoH URL is `https://<sni>:8443/dns-query` (shape defined once in `core/pure/doh.ts`). Caddy stays on `:443` web-only — public page, profile downloads, ACME, web HTTP/3 — and still forwards DoT `:853` → dnsdist `:8853` by SNI.

The credential moved with it: the profile's DoT SNI `<16hex>.dns.nxd.fi` is now the credential for BOTH DoH and DoT (dnsdist's FFI reads the TLS SNI on proto 4|5; `users.cdb` keys by the lowercased SNI plus the `u/<user>/<profile>` alias; `decide.userRecordFor` looks up SNI only). The old per-profile DoH path `/dns-<hex>` — previously passed by Caddy in `X-Orig-Path` through an h2c hop to dnsdist `:8053` — is gone; the `8053` backend no longer exists, `rotate-doh-path` is deleted, and `rotate-dot-name` re-renders the mobileconfig because the SNI sits inside the DoH URL. All profiles must be re-issued and reinstalled (the `kids` profile has no failover); the router's TCP `8443` forward is an owner-side step.

Accepted losses: the Caddy-derived DoH telemetry is gone (per-IP clients, status codes, durations, request counts, the dedicated DoH bucket — `details`/`live` now count every Caddy access-log line as WEB); DoH HTTP/3 is not ported (DoH is TCP + h2 only on `:8443` — dnsdist 2.1's nghttp2 backend rejects HTTP/1.1 with 505); Caddy's DoH method/body-size limits and `?dns=` query-string log scrubbing have no dnsdist equivalent.

## Addendum — production correction to 4f (2026-11-22)

The "Caddy stays on `:443` web-only" and "DoH request limits have no dnsdist equivalent" statements above are superseded the same day on the live server (deploy commits `9a17df8` + `336d86a`). Apple clients — iOS DNSSettings profiles and macOS `.mobileconfig` — ignore the port in the DoH ServerURL and always connect to `:443`. The profile URL stays `https://<sni>:8443/dns-query`, but Apple devices actually dial `https://<sni>/dns-query` on `:443`; the breakage showed as DoH dead on iPhone/macOS while everything else worked.

`server/caddy/Caddyfile`'s `*.{$DOMAIN}` site therefore routes `path /dns-query` — GET/POST only, 64 KB `request_body` cap — via `reverse_proxy https://127.0.0.1:8443` with `transport http { versions 2; tls_server_name {http.request.tls.server_name}; keepalive off }` (`keepalive off` = fresh upstream TLS dial per request, so the dial-time SNI is always that request's client SNI — a pooled h2 connection would pin the first client's): Caddy terminates TLS on `:443` with the wildcard cert and passes the client SNI through as the upstream TLS server name, so dnsdist's FFI reads the same credential. All other `*.dns.nxd.fi` paths still abort; the wildcard site has no `log` block, so DoH on `:443` does not reach access.log (the `{$DOMAIN}` site keeps its log — every access-log line is still web traffic).

Result: two DoH paths — direct `:8443` for clients honoring the port (TLS terminates at dnsdist, real client IP) and `:443` via Caddy for Apple clients (TLS terminates at Caddy, re-encrypted h2 to dnsdist `:8443`, source `127.0.0.1` — the pre-4f `:8053` hop's shape, so per-IP DoH rate-limit aggregation is unchanged). dnsdist remains the DNS decision engine on both paths; the SNI credential model is unchanged. Caddy's method/body limits apply to the `:443` path only — direct `:8443` clients are governed by dnsdist alone.

Follow-up later the same day: the "profile URL stays `https://<sni>:8443/dns-query`" statement above is superseded — `dohUrl(sni)` in `core/pure/doh.ts` now returns the portless `https://<sni>/dns-query` (`DOH_HTTPS_PORT` deleted), so every generated profile dials `:443` through the Caddy route and the `:443` path is the canonical client path, not an Apple-only fallback. dnsdist `0.0.0.0:8443` stays public for explicit-port clients (including already-issued profiles); `dohProbe`/the add-profile probe retarget `127.0.0.1:443` (the client path through both hops).

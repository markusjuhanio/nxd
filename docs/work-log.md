## [2026-11-20 18:19] [nxd] [main] roadmap 2b A3 list fetcher — implemented

**Objective & Rationale**: Roadmap 2b stage A task A3 of 5: build and validate the blocklist input files A4's CDB generator will read, while Pi-hole stays the live blocker. Plan `.agents/plans/2026-11-20-a3-list-fetcher.md` — approved by owner 2026-11-20; implemented same day.

**Implementation Plan Summary**:
- `core/lists/sources.ts` — `LIST_SOURCES` catalog (owner's 15 adlist urls → 8 categories) + `listFileName` (`sha256(url)[:16].txt` — the name A4 reads back). `lists-import` joins enabled `adlist` rows to the catalog (dry-run report default; `apply` = one audited full-table replace); `lists-update` cron-fetches 4×/day at :50 to `/var/lib/nxd/lists/`, keeps last good on fail/empty/>50% shrink; `check`/`details` `Lists` row shows ` · fetch ok/total` and `lists` warns failed/stale/empty-table.
- Shared Pi-hole row protocol `SEP`/`unhex` moved to `core/pihole/db.ts` (own-import + lists-import reuse the hex-armored `char(31)` wire format). `ServerContext` gains `listsDir`/`listsSrcDir`/`listFetch`.
- One `writeStore` transaction per run (`files: []` — `lists` feeds no generated file); orphan `*.txt` sweep each update; `file://` reads confined to `listsSrcDir` children.
- Owner call during review: a zero-name `file://` list is legitimate (repo-owned fi-scam is header-only) — the empty-list error applies to fetched urls only.

**Walkthrough Summary**:
- Implemented the full slice + tests (567/567), KIs and Finnish owner manuals; `npm run check` green.
- Four independent verify-changes rounds. r1: duplicated module rows in `core/01-shared-core.md` (fixed). r2: publish-scope checklist line missing the `lists` writers (fixed). r3 HIGH: fi-scam.txt is header-only → `lists-update` would report `14/15 ok` forever; owner chose option A (empty `file://` ok, shrink guard still applies when a local file loses its names). r4: no findings.

**Evidence**:
- Verified: `npm run check` — tsc, eslint, prettier, 567/567 tests (this session).
- Verified: review round 4 report — `Change review #4: no findings` (subagent, `.agents/reports/verification-findings.md`).
- Verified: new tests cover import dry-run/apply + counters, fetch ok/http-error/shrink/empty paths, `file://` confinement + empty-local semantics, orphan sweep, `check`/`details` suffix + warn cases, commands golden.
- Verified: owner mini run on `c1eb009` — `lists-import` 15 rows, skipped/not-in-catalog/not-in-adlist all 0; `apply` writes + `database:` line; category counts `ads|4 adult|2 bypass|1 dyndns|1 gambling|1 nosafesearch|1 piracy|1 threat|4`; `lists-update` `15/15 ok` exit 0 (fi-scam `ok 0` — empty local list per owner call); `ls /var/lib/nxd/lists` = 15; `check` `Lists · 1h ago · 3.2M domains · fetch 15/15` no flag; cron line `50 5,11,17,23` deployed; second run `15/15 ok` exit 0.

**Execution Rules**: Pi-hole remains the active blocker; a new blocklist goes into `LIST_SOURCES` + `lists-import apply`, not only the Pi-hole UI; `apply` is idempotent (full-table replace, resets fetch columns); last good file never replaced by a worse download.

**Current Status / TODOs**:
- [x] Core + commands + registration (links/commands/cron), tests, KI + Finnish owner docs
- [x] `npm run check` green; 4 review rounds, round 4 no findings
- [x] Commit + push `c1eb009`, deployed on mini
- [x] Owner mini run — all 8 plan steps passed; roadmap A3 marked done

**Blockers**: None

**Files Modified**: `core/{lists/sources,store/db,pihole/{db,own-import,lists-import},runtime/context,system/{commands,lists-update},checks/{lists,check,details}}.ts`, `commands/system/{lists-import,lists-update}.ts`, `commands/checks/{check-all,check-details}.ts`, `server/{links,cron/nxd}`, `tests/{helpers,core/{lists/sources,store/db,pihole/lists-import,system/{lists-update,commands},checks/{lists,check}},commands/{system/{lists-import,lists-update},checks/{check-all,check-details}}}.ts`, `docs/ki/{conventions,core/01-shared-core,server/{02-profiles-and-filtering,04-operations-and-deploy,05-monitoring-and-cli,06-conventions}}.md`, `docs/manual/{01-manual,02-reference,03-troubleshooting,05-recovery}.md`
**Plan**: `.agents/plans/2026-11-20-a3-list-fetcher.md`
**Git Context**: `c1eb009 add blocklist catalog, import and fetcher` on `main`, pushed and deployed

**Verification Status**: Verified - No Issues
**Pushed**: Yes (c1eb009)
**Deployed**: Yes (c1eb009 — owner's `deploy` output `deployed c1eb009`, `check` clean)
**Status**: Done

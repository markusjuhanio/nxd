## [2026-11-23 09:11] [nxd] [main] 4d P5 — stale text and dead code

**Objective & Rationale**: roadmap 4d task P5 — base-check W14 list + Part-6 dead exports, `EXPECTED` rebuilt from the owner's `ss` output, `dns/deploy.sh` re-exec branch dropped (owner decision 2026-11-23).

**Plan**: `.agents/plans/2026-11-23-p5-stale-dead-code.md` — approved, implemented, reviewed.

**Implementation Plan Summary**:
- W14 stale text fixed (confirmPartial, `bundle-build`/`config.cdb`, `unwireName`, `check-all.sh` TOP_EXCLUDE, restore-test cite, debugLog cites, node:sqlite watch condition removed).
- Dead code out: `bin.free`/`bin.grep`, `grepHandler`, `parseAccountRows`/`accountsLua`/`ACCTS_C3Z` → `AccountRow[]` literals, `snapshot`/`Snapshot` unexported, `InspectProfile.missing`, `CheckData` avail fields.
- `EXPECTED` rebuilt to the owner's `ss` list (dropped 8080/5399/67/123/5353); `deploy` drops the pre-S11 `dns/deploy.sh` candidate.
- Docs synced: re-exec trio → pair (conventions, KI-04/06, README guard, manuals 02/06), bin row + parseListLine row in 01-shared-core.

**Walkthrough Summary**:
- `npm run check` green (576 tests; probes test pins a dropped port warning; deploy test pins `no deploy script in checkout` + deploy.sh never spawned).
- Change review: round 1 one low (bin row in 01-shared-core still listed grep/free — fixed), round 2 no findings.

**Evidence**:
- Verified: `npm run check` green in-repo; review report `.agents/reports/verification-findings.md` (round 2 "no findings").
- Unverified: real `check` `Listening` row on mini — owner test pending.

**Current Status / TODOs**:
- [x] implement P5
- [x] `npm run check` green
- [x] change review — findings fixed through round 2 (clean)
- [ ] commit + push
- [ ] owner: deploy → `file-check accept` → `check` (`Listening · OK`)

**Blockers**: None

**Files Modified**: 31 files — `core/{cdb/names.ts,checks/{check,files,inspect,machine,probes}.ts,runtime/{bin,cli}.ts,system/{commands,restore-test}.ts}`, `server/deploy.ts`, `tests/**` (10 files), `docs/ki/{conventions.md,core/01-shared-core.md,server/{README,04-operations-and-deploy,06-conventions}.md}`, `docs/manual/{02-reference,06-technologies}.md`, `docs/plans/roadmap.md`

**Git Context**: pending

**Verification Status**: Verified - No Issues

**Status**: In progress

## [2026-11-23 08:10] [nxd] [main] live — DoH activity ticks

**Objective & Rationale**: owner asked whether `live` can show DoH requests again (it dropped them at roadmap 4f when the `*.{$DOMAIN}` site lost its `log` block). Chosen fix: counter ticks from dnsdist's `/run/dnsdist/doh` bucket dump — counts only, no new logging surface.

**Implementation Plan Summary**:
- `dohDump`/`dohDelta` in `core/dnsdist/stats.ts` — the `/run/dnsdist/doh` parse (was inline in `check.ts`, now shared) + the per-key growth delta for the poll.
- `check.ts` uses `dohDump` for the `DoH` USAGE row — behavior unchanged.
- `live` polls the dump (≤30 s cadence, deltas accumulate) and emits `DoH   N req/Ns` per `live [seconds]` window — live.sh's `IV` contract restored (default 30, min 5, usage error otherwise; the TS port had dropped the arg); header `DoH per N s`.
- Review r1 (ticks): medium — same-minute bucket drop = dnsdist restart, `dohDelta` counts it all-new; low — Finnish `-tikkeinä`. r2 clean.
- Review r1 (seconds arg): medium — `ivSec*1000` overflowed Node's 32-bit timer for huge args (1 ms hot loop); fixed with capped poll + window accumulator + `Number.isFinite`. Low — stale comment, missing command test (added `tests/commands/system/live.test.ts`).

**Walkthrough Summary**:
- `npm run check` green (576 tests; `dohDump`/`dohDelta` unit tests incl. rotation + restart; `dohWindow` window/gap tests; command-level arg tests).
- Change review: ticks r2 clean; seconds-arg r1 (timer overflow) → r2 (window mislabel, gap, untested) → r3 (first-window anchor) — all fixed, r3 residuals closed.

**Evidence**:
- Verified: `npm run check` green in-repo; change-review report `.agents/reports/verification-findings.md` (round 2 "no findings"); producer format verified against `dnsdist.conf` `maintenance()` dump.
- Unverified: real `live` output on mini — owner test pending.

**Current Status / TODOs**:
- [x] implement `DoH` ticks + KI/manual docs
- [x] `npm run check` green
- [x] change review — findings fixed through round 5 (last: 1 accepted LOW — ≥24.8-day windows label a multi-window span; absurd input, count stays true)
- [x] commit + push `ddef075` (ticks) + `598aa72` (`live [seconds]`)
- [x] owner: `deploy` on mini → `live 5` → header `DoH per 5 s`, `DoH 3 req/5s` / `DoH 77 req/5s` lines while browsing (owner output 08:53); `live abc` usage error unit-tested, not owner-run

**Blockers**: None

**Files Modified**: 18 files — `commands/system/live.ts`, `core/{system/{live,commands}.ts,dnsdist/stats.ts,checks/check.ts}`, `tests/{commands/system/live.test.ts(new),core/system/{live,commands}.test.ts,core/dnsdist/stats.test.ts}`, `docs/ki/{conventions.md,core/01-shared-core.md,server/01-architecture-and-flow.md,server/05-monitoring-and-cli.md}`, `docs/manual/{01-manual.md,02-reference.md,03-troubleshooting.md}`
**Plan**: None (direct ask in session)
**Git Context**: `598aa72` restore live [seconds] doh window (pushed)
**Verification Status**: Verified - No Issues
**Pushed**: Yes (`598aa72`)
**Deployed**: Yes (`598aa72` on mini — owner `live 5` output shows the new header/windows)
**Status**: Done

## [2026-11-23 01:24] [nxd] [main] 4d P4 — hidden-error fixes

**Objective & Rationale**: roadmap 4d task P4 (base-check W19/W20/W21/W10/W23): stop `check` from printing healthy values over failed probes — bundle marker only after a real reload, `ss` failure renders `unknown` + `listening` warn, `stream()` reports spawn failures, deploy's `caddy adapt` uses the service env files, own-domain row helpers take the two fields they use.

**Plan**: `.agents/plans/2026-11-23-p4-hidden-errors.md` — preapproved ("plan rdy and reviewed, changes done and reviewed → commit and push").

**Implementation Plan Summary**:
- `dnsdist.conf` `maintenance()`: `writeBundleVersion(v)` only when all three `pcall` reloads succeed; a failed reload keeps the old marker → existing `bundle` DRIFT warn.
- `dotOpen`/`listeningPorts` → `null` on failure; `CheckData`/`DetailsData` `dot.open`/`listening` nullable; `check` warns `listening`; `check`/`details` rows render `unknown`.
- `stream()`'s `closed` rejects `ExecError` (spawnMessage) on the child `error` event like `run()`; `FakeChild.fail` + `spawnError` fixture field simulate it.
- `caddyEnv(ctx)` in `core/runtime/config.ts` merges `config.env` + `ovh.env` (later wins); deploy's `caddy adapt` and `update-caddy`'s `caddy validate` both use it.
- `OwnKey` `{level, target}` for `ownStoreDrop`/`listOwnDomains`/`ownStoreKey`; lifecycles and `show-domains` pass keys, no more five-field fake `OwnTarget`s.

**Walkthrough Summary**:
- Plan written, check-plan.sh clean, plan review 2 rounds (r1: 6 findings fixed — wrong file cites, `debug-user` arg shape, FakeChild deferral; r2 clean).
- Implementation coupled (signatures → callers → tests) so kept in-session; `own-domains` test helper slimmed to keys for the row-only calls, full `OwnTarget` kept for add/delete tests.
- Two test bugs caught on first run: check-all row padding (`Listening  · unknown`), deploy fixture needs a pending diff for the linter gate — both fixed.
- `npm run check` green (570 tests); change review round 1: no findings.

**Evidence**:
- Verified: `npm run check` green in-repo (typecheck, eslint, prettier, 570 tests); change-review report `.agents/reports/verification-findings.md` (round 1 "no findings"); all five fixes cite file:line in the plan.
- Verified (owner, mini): `deploy` → `deployed 0605a2b`; `file-check accept` → `baseline saved: 305 entries`; `check` network OK, `Listening · OK`, `Bundle · v68` no DRIFT; `debug-user nxd_markus 5` publish → `check` `Bundle · v69` (marker moved after the real reload); `debug-user off` → `log deleted`; `show-domains nxd_markus` → same sections/rules; `live` → header printed, Ctrl-C exits (no DoH rows by design since 4f — DoH left the access log).
- Unverified: dnsdist reload-failure path (no way to force a bad bundle without breaking the service — the DRIFT side is covered by the existing check logic).

**Execution Rules**: server deploy/tests are owner-run; no server/production ops from here.

**Current Status / TODOs**:
- [x] implement P4 (W19/W20/W21/W10/W23) + KI/manual docs
- [x] `npm run check` green
- [x] change review round 1 — no findings
- [x] commit `f5623b1` + push
- [x] owner: `deploy` on mini → `file-check accept` (305) → `check` all OK
- [x] owner: plan "Test it yourself" all 8 steps — `Bundle` v68→v69 no DRIFT; `show-domains` unchanged; `live` works

**Blockers**: None

**Files Modified**: 29 files — `server/{deploy.ts,dnsdist/dnsdist.conf}`, `core/{checks/{check,details,probes}.ts,runtime/{config,exec}.ts,system/update-caddy.ts,users/own-domains.ts,users/lifecycle.ts,profiles/lifecycle.ts,accounts/lifecycle.ts}`, `commands/{checks/{check-all,check-details}.ts,users/show-domains.ts}`, `tests/**` (9 files), `docs/ki/{conventions.md,core/01-shared-core.md,server/01-architecture-and-flow.md,server/04-operations-and-deploy.md,server/05-monitoring-and-cli.md}`, `docs/manual/03-troubleshooting.md`
**Plan**: `.agents/plans/2026-11-23-p4-hidden-errors.md`
**Git Context**: `f5623b1` stop hiding probe, spawn and reload failures
**Verification Status**: Verified - No Issues
**Pushed**: Yes (f5623b1)
**Deployed**: Yes (0605a2b — owner `deploy` output)
**Status**: Done

## [2026-11-23 00:10] [nxd] [main] 4d final base check — workaround scan recorded

**Objective & Rationale**: roadmap 4d — `scan-workarounds` over the whole repo on the finished base; report results and open items into the work order.

**Implementation Plan Summary**:
- Report: `.agents/reports/workarounds-2026-11-22-base-check.md` (findings W1–W23, choices D1–D5, tasks P1–P7, server checks). Reviewed in place (5 rounds, clean); report-only, no code changed.
- Roadmap `## 4d` marked done; owner decisions recorded: D1 shared job-status record, D3 exit 1 everywhere, D5 remove deleted-file cites; D2 decided later the same session (store table), D4 (next deploy reruns failed actions). Task list runs next: P1→P4→P5→P3→P2→P6 then D1–D5, before items 4e/5/6; P7 (`profiles.path`) stays pending owner review.

**Evidence**:
- Verified: `git grep`/`grep -r` counts (432 `.sh:NN` cites), file:line re-reads for the Verified-tagged findings; review reports `review-4d-base-check{,-r2,-r3,-r4,-r5}.md` (r1: 5 findings fixed; r2–r5: 1 low + clean).
- Survey-sourced findings carry the scan passes' cites (marked in the report); six server checks deferred to the owner (list in the report and roadmap).

**Current Status / TODOs**:
- [x] scan + report
- [x] owner decisions recorded (D1–D5)
- [x] tasks in roadmap, committed + pushed (`5dd7d51`)
- [x] owner: the six server checks — done 2026-11-23, results recorded in roadmap 4d
- [x] owner: P7 decided — drop the `profiles.path` column

**Blockers**: None

**Files Modified**: `docs/plans/roadmap.md`
**Git Context**: `5dd7d51` record 4d base-check results and tasks in roadmap
**Verification Status**: Verified - No Issues
**Pushed**: Yes (5dd7d51)
**Deployed**: Not needed (docs only)
**Status**: Done

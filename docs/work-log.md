## [2026-11-22 21:13] [nxd] [main] Lists row shows unique blocklist.cdb names

**Objective & Rationale**: owner chose "Show unique only" — the `Lists` row `domains` (raw Σ `name_count` ≈ 4.9M, duplicates counted per list) becomes the live `current/blocklist.cdb` record count (≈3.0M), read from its 2048-byte header via new `cdbRecordCount` (`Σ(len >> 1)`).

**Plan**: `.agents/plans/2026-11-22-lists-unique-domains.md` — approved, same session (Size: small).

**Walkthrough Summary**:
- `cdbRecordCount(path)` added to `core/cdb/read.ts`: header-only, validates size + table bounds, `null` on missing/short/invalid.
- `listsStatus.domains` is now `number | null` from `current/blocklist.cdb`; `listsRowText` drops the `M domains` segment when null (no misleading `0.0M`).
- Tests cover count/empty/missing/corrupt cdb and the null/present row text; KI modules + Finnish manual updated.
- Change review #1: 1 low (stale test comment, fixed); #2 clean; gate marked.

**Evidence**:
- Verified: header math `Σ(len >> 1)` = record count — reproduced on a generated 50k-record cdb this session + reviewer repro; `npm run check` 560/560, lint+typecheck+prettier green.
- Unverified: live `check` output on mini — plan "Test it yourself" after deploy.

**Current Status / TODOs**:
- [x] implement + local checks
- [x] change review (clean, gate marked)
- [ ] owner approval → commit + push
- [ ] owner: deploy on mini, run plan "Test it yourself" steps

**Blockers**: None

**Files Modified**: `core/cdb/read.ts`, `core/checks/lists.ts`, `tests/core/cdb/read.test.ts`, `tests/core/checks/{lists,check}.test.ts`, `tests/commands/checks/{check-all,check-details}.test.ts`, `docs/ki/{conventions,core/01-shared-core,server/05-monitoring-and-cli}.md`, `docs/manual/03-troubleshooting.md`, `docs/work-log.md`
**Plan**: `.agents/plans/2026-11-22-lists-unique-domains.md`
**Git Context**: uncommitted on main
**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-11-22 20:30] [nxd] [main] roadmap 4c fallback resolver — done

**Objective & Rationale**: Roadmap 4c — dnsdist falls back to DNS4EU `86.54.11.1` only when unbound does not answer; blocking stays on during fallback; `check` warns loudly while the fallback is in use.

**Implementation Plan Summary**:
- Plan `.agents/plans/2026-11-22-fallback-resolver.md` — owner approved 2026-11-22 after 1 plan-review round (1 major + 3 minor findings, all fixed; plan not marked small → implementation in a new session). Design: dnsdist `firstAvailable` + `order` native failover (unbound order 1, dns4eu order 2; dns4eu health check every 10 s, `mustResolve`, `maxCheckFailures=2`, `rise=2`); `maintenance()` dumps `getServers()` states to `/run/dnsdist/upstream`; `check` parses it → `Resolver` row + `fallback`/`fallback-down` warns; `ufw/before.rules` gains the only `_dnsdist` WAN exception (`86.54.11.1` UDP+TCP 53); `before6.rules` untouched.

**Walkthrough Summary**:
- Plan written, `check-plan.sh` ok; plan review round 1 found 4 findings — `sudo` missing on the `/run/dnsdist/upstream` read (dir is `_dnsdist` 0750), the unbound-stop test also trips the `services` warn, owner wording used dnsdist-internal names, stale-file gap undocumented — all fixed, re-check ok. Owner approved 2026-11-22.
- Implemented per plan: `dnsdist.conf` gains the `dns4eu` backend (`86.54.11.1`, `order=2`, health check every 10 s, `mustResolve`) + `setServerPolicy(firstAvailable)`; `maintenance()` writes `name=up|down` lines to `/run/dnsdist/upstream` via tmp+`os.rename`, only when the text changes; `ufw/before.rules` accepts `_dnsdist` → `86.54.11.1` UDP+TCP 53 before the egress LOG/REJECT pair; `before6.rules` untouched.
- `check` parses the state file into `{active, fallback}` (`core/checks/check.ts`), pushes `fallback`/`fallback-down` network warns, and `check-all.ts` renders a `Resolver` row (`unbound`/`FALLBACK dns4eu`/`DOWN`/`unknown`, ` · fallback down` suffix); `context.ts`/`tests/helpers.ts` carry the `dnsdistUpstream` path.
- Tests: upstream state matrix + warn assertions in `check.test.ts`, `Resolver` row/header rendering in `check-all.test.ts`. Docs via two background workers: KI modules + conventions coupling lines; Finnish manuals + `.agents/reports/owner-docs-manual.md`.
- Change review #1 found 4 low doc-wording findings (both-down `fallback` semantics in KI/manuals, 3 Finnish typos) — all fixed; review #2 clean.
- Committed `e0deb6d` (approved message), pushed to `origin/main`; owner deployed on mini and ran plan steps — upstream file shows both `up`, `Resolver · unbound`, fallback dig + DoH resolved while unbound was stopped.
- Owner testing exposed a DoT stall during fallback: tcpdump showed dnsdist forwards the check probe's minimal query over TCP and DNS4EU never answers; byte-diff vs a working query + controlled replays showed DNS4EU's TCP service drops EDNS-less queries while answering all EDNS/realistic client shapes (UDP answers regardless). A real-client-shaped EDNS query through the live DoT path resolved. Fix: `dot-test` probe query in `core/checks/probes.ts` now carries an EDNS OPT (AR=1) so it mirrors a real client; review #3 clean.

**Evidence**:
- Verified: `npm run check` green — typecheck, eslint, prettier, `node --test tests/` 559/559 (this session, after the probe fix too).
- Verified: change reviews — #1 4 low findings (fixed), #2 no findings, #3 no findings (probe fix); gate marked (`.agents/reports/verification-findings.md`).
- Verified on mini (owner output): deploy of `e0deb6d` ok; `/run/dnsdist/upstream` = `unbound=up`/`dns4eu=up`; `Resolver · unbound`; with unbound stopped, fallback UDP dig + DoH resolve and blocking returns `0.0.0.0`; tcpdump shows the DoT probe's EDNS-less query ignored by DNS4EU over TCP while an EDNS query through the same DoT path is answered.
- Noted: step-3 header showed `network CHECK dnsdist-out caddy-out` warns (kernel-journal hits inside the 24 h window) instead of the plan's `network OK` — unrelated to the resolver change, recorded as mostly-pass.
- Verified: dnsdist 2.1 Lua API against dnsdist.org docs — `newServer` params (`order`, `checkInterval`, `maxCheckFailures`, `rise`, `mustResolve`), `setServerPolicy(firstAvailable)`, `getServers()`/`Server:isUp()`/`getName()`; repo pins dnsdist-21 (`server/apt/dnsdist-21.list`).
- Unverified: dnsdist Lua syntax on the real daemon — `dnsdist --check-config` runs at deploy on mini (no dnsdist on the Mac); live failover is proven only by the owner's `after push` steps.
- Verified: plan review report `.agents/reports/plan-review-2026-11-22-fallback-resolver.md`.

**Execution Rules**: plan `.agents/plans/2026-11-22-fallback-resolver.md`; owner test steps are `after push` on mini (deploy → file-check accept → stop/start unbound → `check` warns) — 9 steps in the plan.

**Current Status / TODOs**:
- [x] Plan written, `check-plan.sh` ok, plan review round 1 findings fixed, owner approved
- [x] Implement per the plan — dnsdist.conf + before.rules + context/check/check-all + tests + docs
- [x] `npm run check` green (559/559), change review #2 clean, HANDOFF pending
- [x] Commit + push `e0deb6d`; owner deploy on mini done
- [x] Owner `after push` steps on mini — all 9 pass (step 3 mostly-pass: stale `dnsdist-out`/`caddy-out` journal warns; step 7 `dnssec` warn expected on fallback)
- [x] Probe fix `138b1c0` — committed, pushed, deployed; `DoT test · OK` verified on live fallback
- [x] Unbound start failure found at step 8 — pre-existing C1 bug `local-ptr` → fixed `local-data-ptr` (`e7eadcc`), deployed, `Services · OK (3/3)`
- [x] Step 9 — `journalctl -k --since "-15 min" | grep DNSDIST-OUT` empty
- [x] Finalize: roadmap 4c marked done, work-log done, plan deleted

**Blockers**: none

**Files Modified**: `server/dnsdist/dnsdist.conf`, `server/ufw/before.rules`, `core/runtime/context.ts`, `core/checks/check.ts`, `core/checks/probes.ts`, `commands/checks/check-all.ts`, `tests/{helpers.ts,core/checks/check.test.ts,commands/checks/check-all.test.ts}`, `docs/ki/{conventions.md,core/01-shared-core.md,server/01-architecture-and-flow.md,server/03-security-and-networking.md,server/05-monitoring-and-cli.md,server/README.md}`, `docs/manual/{01-manual,02-reference,03-troubleshooting,06-technologies}.md`, `docs/work-log.md` (this entry)
**Plan**: `.agents/plans/2026-11-22-fallback-resolver.md`
**Git Context**: `e0deb6d` fall back to dns4eu when unbound is down; `138b1c0` add edns opt to the dot-test probe query; `e7eadcc` fix local-ptr to local-data-ptr in unbound local-names

**Verification Status**: Verified - No Issues (change reviews #2-#4 clean; `.agents/reports/verification-findings.md`)
**Pushed**: Yes (`e7eadcc`)
**Deployed**: Yes (`e7eadcc` on mini — owner output "deployed e7eadcc")
**Status**: Done

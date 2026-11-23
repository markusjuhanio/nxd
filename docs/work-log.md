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
- Unverified: dnsdist reload-failure path has no local test (no Lua runner) — owner test steps 1-5 on mini cover the happy path and `check`'s DRIFT signal.

**Execution Rules**: server deploy/tests are owner-run; no server/production ops from here.

**Current Status / TODOs**:
- [x] implement P4 (W19/W20/W21/W10/W23) + KI/manual docs
- [x] `npm run check` green
- [x] change review round 1 — no findings
- [x] commit `f5623b1` + push
- [ ] owner: `deploy` on mini → `file-check accept` → `check` all OK
- [ ] owner: plan "Test it yourself" — `debug-user nxd_markus 5` publish → `check` `Bundle · v…` no DRIFT → `debug-user off`; `show-domains nxd_markus` unchanged; `live` header + Ctrl-C

**Blockers**: None

**Files Modified**: 29 files — `server/{deploy.ts,dnsdist/dnsdist.conf}`, `core/{checks/{check,details,probes}.ts,runtime/{config,exec}.ts,system/update-caddy.ts,users/own-domains.ts,users/lifecycle.ts,profiles/lifecycle.ts,accounts/lifecycle.ts}`, `commands/{checks/{check-all,check-details}.ts,users/show-domains.ts}`, `tests/**` (9 files), `docs/ki/{conventions.md,core/01-shared-core.md,server/01-architecture-and-flow.md,server/04-operations-and-deploy.md,server/05-monitoring-and-cli.md}`, `docs/manual/03-troubleshooting.md`
**Plan**: `.agents/plans/2026-11-23-p4-hidden-errors.md`
**Git Context**: `f5623b1` stop hiding probe, spawn and reload failures
**Verification Status**: Verified - No Issues
**Pushed**: Yes (f5623b1)
**Deployed**: No
**Status**: In progress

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
- [ ] owner: the six server checks when convenient — a task line in roadmap 4d
- [x] owner: P7 decided — drop the `profiles.path` column

**Blockers**: None

**Files Modified**: `docs/plans/roadmap.md`
**Git Context**: `5dd7d51` record 4d base-check results and tasks in roadmap
**Verification Status**: Verified - No Issues
**Pushed**: Yes (5dd7d51)
**Deployed**: Not needed (docs only)
**Status**: Done

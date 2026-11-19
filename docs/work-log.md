## [2026-11-19 15:17] [nxd] [main] core/commands split 5b-4 updaters — done

**Objective & Rationale**: Roadmap step 5b-4: convert `ovh-dyn`, `update-caddy`, `sync-dnsdist-cert`, `safesearch-update` to the typed core/commands shape; folds `execCode` copies (update-caddy, sync-dnsdist-cert), `installAs` create-case (sync-dnsdist-cert → new `installOwned`), `sedValues` copy (update-check). `update-check` stays the last alias (shared with `check`) — the command migration is finished.

**Implementation Plan Summary**:
- Plan approved 2026-11-19 after 3 review rounds (5 findings r1, 2 low r2, r3 clean): [plan](file:///Users/markus/nxd/.agents/plans/2026-11-19-s5b4-updaters.md); reports in `.agents/reports/plan-review-s5b4-updaters*.md`.
- New `ctx.dynFetch` hook for ovh-dyn fetch injection; `updateCaddy` gets `{buildOnly, emit}` + `'built'|'installed'|'failed'`; safesearch resolve failure moves stdout→stderr; ExecError stderr line appears on update-caddy/sync-dnsdist-cert child-failure paths (same delta as earlier steps).

**Walkthrough Summary**:
- Implemented all four conversions plus `installOwned`/`installAs` in `core/dnsdist/dnsdist.ts`, the `sedValues` dedup into `core/runtime/config.ts` and `ctx.dynFetch` in `core/runtime/context.ts`; rewrote the four core tests, added four `runMain` command tests, delegation pairs 5→1; KI docs updated.
- `npm run check` green; change review #1 no findings; committed `cf16b5b`, pushed; owner deployed on mini and ran all six "Test it yourself" steps — all pass.

**Evidence**:
- Verified: plan review round 3 — no findings ([report](file:///Users/markus/nxd/.agents/reports/plan-review-s5b4-updaters-r3.md)).
- Verified: `npm run check` — tsc/eslint clean, prettier clean on changed files (only pre-existing git-ignored `.devin/config.local.json` warns), `node --test tests/` 462/462.
- Verified: change review #1 — no findings ([report](file:///Users/markus/nxd/.agents/reports/verification-findings.md)).
- Verified: owner on mini — `deploy` → `deployed cf16b5b`, `deploy status` in sync, `file-check accept` baseline saved (308 entries); `sudo ovh-dyn.ts` → `ovh dynhost ok: nochg …` exit 0; `sudo update-caddy --build-only` → old/new version + `build ok, not installed`; `sudo sync-dnsdist-cert` → synced line and `check` all OK; `sudo safesearch-update.ts` → `no change`.

**Current Status / TODOs**:
- [x] Implement the approved plan (`.agents/plans/2026-11-19-s5b4-updaters.md`)
- [x] `npm run check` green
- [x] Change review
- [x] Commit and push (`cf16b5b`)
- [x] Owner deploys on mini + "Test it yourself" steps

**Blockers**: None

**Files Modified**: `commands/system/{ovh-dyn,safesearch-update,sync-dnsdist-cert,update-caddy}.ts`, `core/{dnsdist/dnsdist,runtime/config,runtime/context,system/ovh-dyn,system/safesearch-update,system/sync-dnsdist-cert,system/update-caddy,system/update-check}.ts`, `tests/commands/delegation.test.ts`, `tests/core/system/{ovh-dyn,safesearch-update,sync-dnsdist-cert,update-caddy}.test.ts`, new `tests/commands/system/{ovh-dyn,safesearch-update,sync-dnsdist-cert,update-caddy}.test.ts`, `docs/ki/{core/01-shared-core,server/06-conventions}.md`, `docs/plans/roadmap.md`, `docs/work-log.md` (this entry)
**Plan**: `.agents/plans/2026-11-19-s5b4-updaters.md`
**Git Context**: `cf16b5b` implement core/commands split step 5b-4, pushed

**Verification Status**: Verified - No Issues
**Pushed**: Yes (cf16b5b)
**Deployed**: Yes (cf16b5b — owner `deploy`/`deploy status` output on mini)
**Status**: Done

## [2026-11-19 13:42] [nxd] [main] Caddy access-log nested-fields fix — done

**Objective & Rationale**: Roadmap item before 5b-3: `caddyEntry` (`core/checks/probes.ts`) reads `remote_ip`/`uri` flat but the real log nests them under `request` → `details` DoH IDLE and `check` Other IPs = 0 since `6ece109`.

**Implementation Plan Summary**:
- Plan approved 2026-11-19 after 4 review rounds: [plan](file:///Users/markus/nxd/.agents/plans/2026-11-19-caddy-log-nested-fields.md); reports in `.agents/reports/plan-review-caddy-log-nested*.md`.
- `caddyEntry` now reads `request.remote_ip`/`request.uri`; `ts`/`status`/`duration` stay top-level; no flat fallback.

**Walkthrough Summary**:
- Implemented the approved parsing change and rewrote the flat fixtures to the real nested log shape.
- Updated the Caddy access-log Repo checklist line and the `probes.ts` KI row.
- `npm run check` passed; independent change review found no issues; committed, pushed and deployed `ab61656`.
- Owner deploy + both "Test it yourself" steps passed on mini.

**Evidence**:
- Verified: `fnm exec --using=.node-version -- npm run check` — tsc, eslint, prettier and 450/450 tests passed (command output).
- Verified: verify-changes round 1 — no findings ([report](file:///Users/markus/nxd/.agents/reports/verification-findings.md)).
- Verified: `git push` — `777f0da..ab61656 main -> main` (command output).
- Verified: owner deploy on mini — `deployed ab61656`, `file-check accept` baseline 308, `check` all OK with `Other · 56 req · 2 IPs` (owner-pasted output).
- Verified: owner "Test it yourself" step 1 — access-log key paths include `request.remote_ip` and `request.uri` (owner-pasted output).
- Verified: owner "Test it yourself" step 2 — `details` shows `DOH · 4,222 req · 98.4% ok` with client IPs and `OTHER · 56 req · 2 IPs` with counts (owner-pasted output).

**Current Status / TODOs**:
- [x] Implement the approved plan (`.agents/plans/2026-11-19-caddy-log-nested-fields.md`)
- [x] `npm run check` green
- [x] Change review: round 1 no findings
- [x] Commit and push `ab61656`
- [x] Owner deploys `ab61656` on mini (`deployed ab61656`, `file-check accept`, `check` OK)
- [x] Owner "Test it yourself" step 1: access-log key paths include `request.remote_ip`/`request.uri`
- [x] Owner "Test it yourself" step 2: `sudo /usr/local/bin/details` shows real DoH clients and other IPs

**Blockers**: None

**Files Modified**: `core/checks/probes.ts`, `tests/core/checks/{probes,details}.test.ts`, `docs/ki/conventions.md`, `docs/ki/core/01-shared-core.md`, `docs/work-log.md` (this entry)
**Plan**: `.agents/plans/2026-11-19-caddy-log-nested-fields.md`
**Git Context**: main @ ab61656 `fix caddy access-log nested fields`, pushed; work-log finalize on top

**Verification Status**: Verified - No Issues
**Pushed**: Yes (ab61656)
**Deployed**: Yes (ab61656 — owner `deploy` output)
**Status**: Done

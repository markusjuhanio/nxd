## [2026-11-24 22:15] [nxd] [main] KI sync: audited f3e65b6..60c75a4 — drift corrected

**Objective & Rationale**: `/sync-kis` audit `f3e65b6`..`60c75a4` (~28 commits, both active domains): KI specs must match code (`docs/ki/` > code > docs > work log). Drift found → corrected in five KI files (+ 3 review-round-1 fixes).

**Implementation Plan Summary**:
- No plan — sync skill flow; one read-only scout per active domain (`server` + `core`), every cited line re-read firsthand before editing.
- Minimal edits only: extend the lines the code contradicted, no rewrites.

**Walkthrough Summary**:
- Scouts returned leads; all verified firsthand. Edits: `usage` `LIMITS` block, `bundle-build` `.publish.lock`, `enableProxyProtocol` Action Guard, `listsUpdate` two-transaction wording, `trimStats` threats-dir sweep, `checkProfileBind` export, exec `stderr:'merge'`/`killAfterMs`, `npm run audit` script.
- Change review round 1 found 3 gaps (KI-04 `restart:caddy` rationale, `live` `/p-*` URI mask, unknown pending-line throw) — all fixed; round 2 no findings.
- Judged not-drift: `pihole`/`pihole.toml` guard lines (still valid conditionally), collect-evidence collection list (summary wording), `DELIMITER_RULE` Action Guard (code-enforced), `ServerContext` path callouts (generic phrasing covers), core README Status entries for 4e (history, reported to owner).

**Evidence**:
- Verified: `usage` prints `LIMITS · none|N refused` + counter rows — `commands/users/usage.ts:87-96`, `core/dnsdist/ratelimit.ts:14-18`.
- Verified: publishes serialize on `.publish.lock` (~180 s, `bundle publish is busy, try again`) — `core/cdb/bundle.ts:122-129`.
- Verified: `listsUpdate` runs up to two `writeStore` transactions (`lists-update catalog` + `lists-update`) — `core/lists/fetch.ts:169-175,248-257`.
- Verified: `trimStats` deletes `/var/lib/nxd-threats` dated `.log` files on the 90-day window — `core/dnsdist/stats.ts:169-188`.
- Verified: `checkProfileBind` exported and called by `deleteProfile`/`deleteUser` — `core/profiles/lifecycle.ts:286-298,315`, `core/users/lifecycle.ts:145-147`.
- Verified: `stderr:'merge'` (bash `2>&1`) + `killAfterMs` default 5000 — `core/runtime/exec.ts:17,324,366,456,514-516`.
- Verified: `restart:caddy` rows (was `reload:`) + `{env.*}` placeholders read only at daemon start — `server/manifest:9-10`, `server/caddy/Caddyfile:2,65-67`, `server/systemd/caddy.service.d/{domain,override}.conf:2`.
- Verified: `live` masks `/p-*` URIs → `/p-***` — `core/system/events.ts:115`; unknown pending line throws `unknown post-action:` and file survives — `server/deploy.ts:867-874`.
- Unverified: whether `ratelimit.stats` can emit duplicate counter keys (`usage` prints one row per key) — check `cat /run/dnsdist/ratelimit.stats` on mini for repeated keys.

**Current Status / TODOs**:
- [x] scout scans both domains
- [x] verify all leads firsthand + apply KI edits
- [x] independent change review — 2 rounds, no findings
- [x] work-log entry
- [ ] commit + push (waiting on owner approval)

**Blockers**: None
**Files Modified**: `docs/ki/conventions.md`, `docs/ki/core/01-shared-core.md`, `docs/ki/server/README.md`, `docs/ki/server/04-operations-and-deploy.md`, `docs/ki/server/05-monitoring-and-cli.md`, `docs/work-log.md`
**Plan**: None
**Verification Status**: Reviewed (docs) - no open findings (`.agents/reports/review-ki-sync.md`, 2 rounds)
**Pushed**: With this commit
**Deployed**: Not needed (docs only, not in `server/manifest`)
**Status**: Done
**Git Context**: audited `f3e65b6`..`60c75a4`

## [2026-11-24 21:29] [nxd] [main] unbound threads per host + expired-answer pin (dns-speed 2b)

**Objective & Rationale**: move unbound's `num-threads` out of the repo into a per-host file (`/etc/unbound/unbound.conf.d/host-threads.conf`, set to each machine's CPU count) and pin `serve-expired-client-timeout: 0`, so a VPS arrives tuned — dns-speed decision step b, pulled forward by the owner 2026-11-24.

**Implementation Plan Summary**:
- `resolver.conf` drops `num-threads: 1` (it sorts last in the `*.conf` glob and would shadow the host file; unbound's own default is also 1); `performance.conf` pins `serve-expired-client-timeout: 0` (unbound ≥1.23 default is 1800 ms).
- New server-only file `/etc/unbound/unbound.conf.d/host-threads.conf` per host (outside repo + manifest; survives deploy — file rows only); `file-check accept` baselines it.
- Doc updates: KI-01 §3.4, KI-04 §4 restore note, manuals (`01-manual` file list, `02-reference` unbound paragraph + file table, `05-recovery` restore step), roadmap + decision follow-up marks.

**Walkthrough Summary**:
- Plan written, self-reviewed (complexity 2/10, no plan-review subagent), owner approved.
- Both config edits + all doc updates applied; independent change review: 1 round, no findings.
- Owner server tests 1–6 passed: `host-threads.conf` created with `num-threads: 2` (mini's `nproc`), `unbound-checkconf` clean, `deployed 456ad74`, `-o num-threads` shows `2`, `file-check accept` 313 entries, `check` all OK (`network OK · machine OK`).

**Evidence**:
- Verified: deploy gates unbound changes on `unbound-checkconf` and rolls back on failure — `docs/ki/server/04-operations-and-deploy.md:49-54`, `server/deploy.ts:793-803` (scout).
- Verified: an unmanaged file in `unbound.conf.d` survives deploy — file rows only, no dir enumeration, `server/deploy.ts:504-509,685-713,747-762` (scout).
- Verified: `fileCheckPaths` watches `/etc/unbound` recursively — `core/runtime/context.ts:124`, `core/checks/files.ts:36-49` (scout).
- Verified: backup `LIST_PATHS` carries `etc/unbound` — `core/system/backups.ts:37`; restore `cp -a` — `docs/manual/05-recovery.md:59`, KI-04:147.
- Verified: `unbound-checkconf` not installed on the Mac — `which` empty this session; `docs/work-log-archive/2026-11.md:284` agrees.
- Verified: owner output — `num-threads: 2` in the new file, `unbound-checkconf` no errors, `deployed 456ad74`, `-o num-threads` → `2`, `file-check` listed the added file, `baseline saved: 313 entries`, `check` all OK.

**Current Status / TODOs**:
- [x] plan written + owner approved
- [x] `resolver.conf`/`performance.conf` edits
- [x] docs updates (KI-01, KI-04, manuals, roadmap, decision doc)
- [x] independent change review — 1 round, no findings
- [x] owner "Test it yourself" steps 1–6 — all passed
- [x] commit + push + deploy (`456ad74`)

**Blockers**: None
**Files Modified**: `server/unbound/resolver.conf`, `server/unbound/performance.conf`, `docs/ki/server/01-architecture-and-flow.md`, `docs/ki/server/04-operations-and-deploy.md`, `docs/manual/01-manual.md`, `docs/manual/02-reference.md`, `docs/manual/05-recovery.md`, `docs/plans/decisions/2026-11-24-dns-speed.md`, `docs/plans/roadmap.md`, `docs/work-log.md`
**Plan**: `.agents/plans/unbound-threads-per-host.md`
**Verification Status**: Verified - No Issues (`.agents/reports/verification-findings.md`, 1 round)
**Pushed**: Yes (`456ad74`)
**Deployed**: Yes (`456ad74` — owner `deploy` output `deployed 456ad74`)
**Status**: Done
**Git Context**: `456ad74` make unbound threads per-host and pin expired answer timeout

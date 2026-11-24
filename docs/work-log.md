## [2026-11-24 21:29] [nxd] [main] unbound threads per host + expired-answer pin (dns-speed 2b)

**Objective & Rationale**: move unbound's `num-threads` out of the repo into a per-host file (`/etc/unbound/unbound.conf.d/host-threads.conf`, set to each machine's CPU count) and pin `serve-expired-client-timeout: 0`, so a VPS arrives tuned — dns-speed decision step b, pulled forward by the owner 2026-11-24.

**Implementation Plan Summary**:
- `resolver.conf` drops `num-threads: 1` (it sorts last in the `*.conf` glob and would shadow the host file; unbound's own default is also 1); `performance.conf` pins `serve-expired-client-timeout: 0` (unbound ≥1.23 default is 1800 ms).
- New server-only file `/etc/unbound/unbound.conf.d/host-threads.conf` per host (outside repo + manifest; survives deploy — file rows only); `file-check accept` baselines it.
- Doc updates: KI-01 §3.4, KI-04 §4 restore note, manuals (`01-manual` file list, `02-reference` unbound paragraph + file table, `05-recovery` restore step), roadmap + decision follow-up marks.

**Walkthrough Summary**:
- Plan written, self-reviewed (complexity 2/10, no plan-review subagent), owner approved.
- Both config edits + all doc updates applied; independent change review: 1 round, no findings.
- Owner server tests pending: 6 steps (create the file from `nproc`, `unbound-checkconf`, deploy, `-o num-threads`, `file-check`/`accept`, `check`).

**Evidence**:
- Verified: deploy gates unbound changes on `unbound-checkconf` and rolls back on failure — `docs/ki/server/04-operations-and-deploy.md:49-54`, `server/deploy.ts:793-803` (scout).
- Verified: an unmanaged file in `unbound.conf.d` survives deploy — file rows only, no dir enumeration, `server/deploy.ts:504-509,685-713,747-762` (scout).
- Verified: `fileCheckPaths` watches `/etc/unbound` recursively — `core/runtime/context.ts:124`, `core/checks/files.ts:36-49` (scout).
- Verified: backup `LIST_PATHS` carries `etc/unbound` — `core/system/backups.ts:37`; restore `cp -a` — `docs/manual/05-recovery.md:59`, KI-04:147.
- Verified: `unbound-checkconf` not installed on the Mac — `which` empty this session; `docs/work-log-archive/2026-11.md:284` agrees.

**Current Status / TODOs**:
- [x] plan written + owner approved
- [x] `resolver.conf`/`performance.conf` edits
- [x] docs updates (KI-01, KI-04, manuals, roadmap, decision doc)
- [x] independent change review — 1 round, no findings
- [ ] owner "Test it yourself" steps 1–6 (server, after push)
- [ ] commit + push + deploy

**Blockers**: None
**Files Modified**: `server/unbound/resolver.conf`, `server/unbound/performance.conf`, `docs/ki/server/01-architecture-and-flow.md`, `docs/ki/server/04-operations-and-deploy.md`, `docs/manual/01-manual.md`, `docs/manual/02-reference.md`, `docs/manual/05-recovery.md`, `docs/plans/decisions/2026-11-24-dns-speed.md`, `docs/plans/roadmap.md`, `docs/work-log.md`
**Plan**: `.agents/plans/unbound-threads-per-host.md`
**Verification Status**: Verified - No Issues (`.agents/reports/verification-findings.md`, 1 round)
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-11-24 21:17] [nxd] [main] DoT idle limit 2 s → 30 s (dns-speed decision 2a)

**Objective & Rationale**: raise dnsdist's DoT idle limit from 2 s to 30 s on mini so a paused phone keeps its connection instead of paying a new TCP + TLS handshake (decision `docs/plans/decisions/2026-11-24-dns-speed.md`, option 2 step a, owner approved 2026-11-24; implementation moved to a new session at owner's request).

**Implementation Plan Summary**:
- `setTCPRecvTimeout(30)` in `server/dnsdist/dnsdist.conf` after the `setProxyProtocolACL` line; doc updates: KI-01, KI-03, `01-manual.md` §2.2, `02-reference.md` Rajat + config sketch, `roadmap.md` item-8 line, decision doc open questions marked answered.
- Owner measures ~2 s before and ~30 s after with an openssl probe (plan "Test it yourself", 5 steps).

**Walkthrough Summary**:
- Plan written, self-reviewed (complexity 1/10, no plan-review subagent), owner approved.
- `dnsdist.conf` edit was already applied; all doc updates done in this session (KI-01 bullet, KI-03 table row, manuals §2.2/Rajat/config sketch, roadmap item 8, decision open questions marked decided + roadmap follow-up tail).
- Independent change review: 2 rounds — 3 low findings (premature "done on mini" wording, "oletus oli" tense, Git Context) fixed; round 2 no findings.
- Owner tests: ~2.7 s idle close before, `deployed 73e8e82`, `file-check accept` 312 entries, `check` all OK, ~30.8 s after — all passed; the 2 s drop through Caddy's layer4 hop is now measured (settles the decision's "Could not be verified" guess).

**Evidence**:
- Verified: `dnsdist --check-config -C` gates the change at deploy — `server/deploy.ts:782-790` read this session.
- Verified: the manifest row carries `restart:dnsdist` — `server/manifest:11` read this session.
- Verified: `dnsdist.conf:21-25` holds the `setTCPRecvTimeout(30)` line with a why-comment after `setProxyProtocolACL` — git diff this session.
- Verified: owner `deploy` output `deployed 73e8e82`; `check` all OK incl. `DoT test`; openssl idle close ~2.7 s before and ~30.8 s after — owner output this session.

**Current Status / TODOs**:
- [x] plan written + owner approved
- [x] `dnsdist.conf`: `setTCPRecvTimeout(30)` applied
- [x] docs updates (KI-01, KI-03, manuals, roadmap, decision doc)
- [x] independent change review (verify-changes) — 2 rounds, 3 low findings fixed, then no findings
- [x] owner "Test it yourself" steps 1–5 — all passed
- [x] commit + push + deploy on mini (`73e8e82`)

**Blockers**: None
**Files Modified**: `server/dnsdist/dnsdist.conf`, `docs/ki/server/01-architecture-and-flow.md`, `docs/ki/server/03-security-and-networking.md`, `docs/manual/01-manual.md`, `docs/manual/02-reference.md`, `docs/plans/decisions/2026-11-24-dns-speed.md`, `docs/plans/roadmap.md`, `docs/work-log.md`
**Plan**: `.agents/plans/dot-idle-timeout.md`
**Verification Status**: Verified - No Issues (`.agents/reports/verification-findings.md`, 2 rounds)
**Pushed**: Yes (`73e8e82`)
**Deployed**: Yes (`73e8e82` — owner `deploy` output `deployed 73e8e82`)
**Status**: Done
**Git Context**: `73e8e82` raise the dot idle limit to 30 s

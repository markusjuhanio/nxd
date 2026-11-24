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

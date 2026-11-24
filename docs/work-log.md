## [2026-11-24 21:05] [nxd] [main] DoT idle limit 2 s → 30 s (dns-speed decision 2a)

**Objective & Rationale**: raise dnsdist's DoT idle limit from 2 s to 30 s on mini so a paused phone keeps its connection instead of paying a new TCP + TLS handshake (decision `docs/plans/decisions/2026-11-24-dns-speed.md`, option 2 step a, owner approved 2026-11-24; implementation moved to a new session at owner's request).

**Implementation Plan Summary**:
- `setTCPRecvTimeout(30)` in `server/dnsdist/dnsdist.conf` after the `setProxyProtocolACL` line; doc updates: KI-01, KI-03, `01-manual.md` §2.2, `02-reference.md` Rajat + config sketch, `roadmap.md` item-8 line, decision doc open questions marked answered.
- Owner measures ~2 s before and ~30 s after with an openssl probe (plan "Test it yourself", 5 steps).

**Walkthrough Summary**:
- Plan written, self-reviewed (complexity 1/10, no plan-review subagent), owner approved.
- `dnsdist.conf` edit was already applied; all doc updates done in this session (KI-01 bullet, KI-03 table row, manuals §2.2/Rajat/config sketch, roadmap item 8, decision open questions marked decided + roadmap follow-up tail).
- Independent change review running (round 1).

**Evidence**:
- Verified: `dnsdist --check-config -C` gates the change at deploy — `server/deploy.ts:782-790` read this session.
- Verified: the manifest row carries `restart:dnsdist` — `server/manifest:11` read this session.
- Verified: `dnsdist.conf:21-25` holds the `setTCPRecvTimeout(30)` line with a why-comment after `setProxyProtocolACL` — git diff this session.
- Unverified: that the 2 s limit really closes DoT connections through Caddy's layer4 hop — owner test step 1 measures it (decision "Could not be verified").

**Current Status / TODOs**:
- [x] plan written + owner approved
- [x] `dnsdist.conf`: `setTCPRecvTimeout(30)` applied (uncommitted)
- [x] docs updates (KI-01, KI-03, manuals, roadmap, decision doc)
- [x] independent change review (verify-changes) — 2 rounds, 3 low findings fixed, then no findings
- [ ] owner "Test it yourself" steps 1–5
- [ ] commit + push + deploy on mini

**Blockers**: None
**Files Modified**: `server/dnsdist/dnsdist.conf` (uncommitted), `docs/ki/server/01-architecture-and-flow.md`, `docs/ki/server/03-security-and-networking.md`, `docs/manual/01-manual.md`, `docs/manual/02-reference.md`, `docs/plans/decisions/2026-11-24-dns-speed.md`, `docs/plans/roadmap.md`, `docs/work-log.md`
**Plan**: `.agents/plans/dot-idle-timeout.md`
**Verification Status**: Verified - No Issues (`.agents/reports/verification-findings.md`, 2 rounds)
**Pushed**: No
**Deployed**: No
**Status**: In progress
**Git Context**: uncommitted; base `4f8094d`

## [2026-11-24 20:04] [nxd] [main] roadmap 4e leftovers — sshd hardening, log2ram purge, caddy restart

**Objective & Rationale**: close the three open items left by roadmap 4e S4 — sshd forwarding/MaxAuthTries hardening, `apt purge log2ram` on mini, `reload:caddy` → `restart:caddy` in the manifest (plan approved by owner 2026-11-24, complexity 2/10, self-checked plan review).

**Implementation Plan Summary**:
- `00-hardening.conf` gains `MaxAuthTries 3`, `X11Forwarding`/`AllowTcpForwarding`/`AllowAgentForwarding` `no` (owner confirmed: no ssh tunnels in use).
- Both Caddy manifest rows `reload:caddy` → `restart:caddy` (owner decision over documenting) — a reload cannot load new `{env.*}` values; `caddy adapt` still validates first.
- `apt purge log2ram` is an owner-run server step; KI-03 SSH row + Finnish owner docs updated to match.

**Walkthrough Summary**:
- Implemented per the plan, no deviations.
- Independent change review: 2 rounds — round 1 found 1 style finding (missing backticks on `MaxAuthTries 3` in the 02-reference file list), fixed; round 2 no findings.

**Evidence**:
- Verified: `npm run check` all green (tsc + eslint + prettier + `node --test`, 635 tests) — command output this session.
- Verified: `sshd -t` pre-flight gates the ssh file and `caddy adapt` gates caddy rows before post-actions — `server/deploy.ts:806`, `:767-779` read this session.
- Verified: change review #2 "no findings" — `.agents/reports/verification-findings.md` this session.
- Verified: owner "Test it yourself" steps 1–6 all passed on mini — `deploy` printed `deployed 7da8f78`, `file-check accept` 312 entries, `check` all OK, `sshd -T` shows the four new values, a fresh ssh login works, `apt purge log2ram` purged, `dpkg -l log2ram` finds nothing — owner output this session.

**Current Status / TODOs**:
- [x] implementation + local checks + docs
- [x] independent change review (2 rounds, no open findings)
- [x] commit + push (`7da8f78`), deployed on mini (owner `deploy` output `deployed 7da8f78`)
- [x] owner "Test it yourself" steps 1–6 on mini — all passed
- [x] finalize: roadmap's three 4e open items marked done with `7da8f78`

**Blockers**: None

**Files Modified**: `server/ssh/00-hardening.conf`, `server/manifest`, `docs/ki/server/03-security-and-networking.md`, `docs/manual/01-manual.md`, `docs/manual/02-reference.md`, `docs/plans/roadmap.md`, `docs/work-log.md`
**Plan**: `.agents/plans/4e-open-items.md`

**Verification Status**: Verified - No Issues (`.agents/reports/verification-findings.md`, 2 rounds)
**Pushed**: Yes (`7da8f78`)
**Deployed**: Yes (`7da8f78` — owner `deploy` output `deployed 7da8f78`)
**Status**: Done
**Git Context**: `7da8f78` harden sshd and restart caddy on config changes

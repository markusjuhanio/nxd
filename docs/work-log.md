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

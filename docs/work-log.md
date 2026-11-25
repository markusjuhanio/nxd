## [2026-11-25 14:04] [nxd] [main] Whitelist common Finnish sites and services

**Objective & Rationale**: add 74 common Finnish domains to `nxd-whitelist.txt` so a blocklist false-flag keeps them reachable on every profile.

**Current Status / TODOs**:
- [x] Implementation + local `LIST_RE` check (all lines pass)
- [x] Change review (#1: 1 style finding, fixed; #2: no findings)
- [ ] Commit + push; owner deploys, runs `bundle-build` and the plan's 4 "Test it yourself" steps on `mini`

**Blockers**: None
**Files Modified**: `core/lists/custom/nxd-whitelist.txt`, `docs/work-log.md`
**Plan**: `.agents/plans/2026-11-25-whitelist-finnish-sites.md` — approved, implemented

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-11-25 14:01] [nxd] [main] Add `set-threats` toggle + privacy-off defaults for new profiles

**Objective & Rationale**: make threat logging (`/var/lib/nxd-threats` lines with user+profile+name) user-configurable; new profiles start with it OFF (stats stays on by default). Existing users keep logging ON via `DEFAULT 0` migration.

**Current Status / TODOs**:
- [x] Plan written; plan review rounds 1-2 done (7+1 findings, all fixed — see `.agents/reports/plan-review-set-threats.md`)
- [ ] Implementation (approved, not started — execute the plan)
- [ ] Docs/KI/manual updates listed in the plan
- [ ] Commit + push; deploy + `systemctl restart dnsdist` on `mini`; owner runs the plan's "Test it yourself" steps

**Plan**: `.agents/plans/2026-11-25-set-threats.md` — approved, not started
**Status**: In progress

## [2026-11-25 14:01] [nxd] [main] Add `set-threats` toggle + privacy-off defaults for new profiles

**Objective & Rationale**: make threat logging (`/var/lib/nxd-threats` lines with user+profile+name) user-configurable; new profiles start with it OFF (stats stays on by default). Existing users keep logging ON via `DEFAULT 0` migration.

**Current Status / TODOs**:
- [x] Plan written; plan review rounds 1-2 done (7+1 findings, all fixed — see `.agents/reports/plan-review-set-threats.md`)
- [ ] Implementation (approved, not started — execute the plan)
- [ ] Docs/KI/manual updates listed in the plan
- [ ] Commit + push; deploy + `systemctl restart dnsdist` on `mini`; owner runs the plan's "Test it yourself" steps

**Plan**: `.agents/plans/2026-11-25-set-threats.md` — approved, not started
**Status**: In progress

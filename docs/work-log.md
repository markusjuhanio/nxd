## [2026-11-25 14:04] [nxd] [main] Whitelist common Finnish sites and services

**Objective & Rationale**: add 74 common Finnish domains to `nxd-whitelist.txt` so a blocklist false-flag keeps them reachable on every profile.

**Walkthrough Summary**:
- 74 domains in 7 dated groups (public services, banks/payment/insurance, media, news-exact, telecom, travel/post, shops, services); `hs.fi`/`is.fi`/`ruutu.fi` as exact names + `www` so `nxd-ads`'s `pongo.*` hosts stay blocked; gambling/alcohol/adult-board sites left out (whitelist beats deny on kids too).
- Owner merged the seed `||suomi.fi^` into the public-services group; review's style finding (trailing blank line) fixed.

**Evidence**:
- Verified: every line matches deploy's `LIST_RE` (`server/deploy.ts`:637) — local node check, 0 bad lines.
- Verified (owner, `mini`): `deploy` → `deployed 90cbc11`; `bundle-build` → `bundle: v103`; `why nxd_markus default www.vero.fi` → `own allow · *.vero.fi`, `reason · own allow rule`; `why nxd_markus default pongo.hs.fi` → `answer · 0.0.0.0 (blocked)`, `reason · blocklist` — all 4 test steps pass.

**Current Status / TODOs**:
- [x] Implementation + local `LIST_RE` check (all lines pass)
- [x] Change review (#1: 1 style finding, fixed; #2: no findings)
- [x] Commit + push; owner deploy + `bundle-build` + all 4 "Test it yourself" steps pass on `mini`

**Blockers**: None
**Files Modified**: `core/lists/custom/nxd-whitelist.txt`, `docs/work-log.md`
**Plan**: `.agents/plans/2026-11-25-whitelist-finnish-sites.md` (deleted at finalize — all test steps passed)
**Git Context**: `90cbc11` add common finnish sites to nxd-whitelist

**Verification Status**: Verified - No Issues
**Pushed**: Yes (`90cbc11`)
**Deployed**: Yes (`90cbc11` — owner output `deployed 90cbc11`, `bundle: v103`)
**Status**: Done

## [2026-11-25 14:01] [nxd] [main] Add `set-threats` toggle + privacy-off defaults for new profiles

**Objective & Rationale**: make threat logging (`/var/lib/nxd-threats` lines with user+profile+name) user-configurable; new profiles start with it OFF (stats stays on by default). Existing users keep logging ON via `DEFAULT 0` migration.

**Current Status / TODOs**:
- [x] Plan written; plan review rounds 1-2 done (7+1 findings, all fixed — see `.agents/reports/plan-review-set-threats.md`)
- [ ] Implementation (approved, not started — execute the plan)
- [ ] Docs/KI/manual updates listed in the plan
- [ ] Commit + push; deploy + `systemctl restart dnsdist` on `mini`; owner runs the plan's "Test it yourself" steps

**Plan**: `.agents/plans/2026-11-25-set-threats.md` — approved, not started
**Status**: In progress

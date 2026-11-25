## [2026-11-25 21:21] [nxd] [main] Split nxd-whitelist names out of inspect own rules

**Objective & Rationale**: `inspect` showed the ~80 whitelist allow names inside each profile's `own rules`, hiding the real own rules; now they print once in a separate `whitelist · N` block. Display only — no data or enforcement change.

**Implementation Plan Summary**:
- `inspect` reads `whitelistRules` once and hides whitelist-matching allows (below+name) from each profile's own-rules count/list; one `whitelist · N` block prints after the profile blocks in file order.
- `commands` list text updated (Repo checklist: behavior change → `commands` text); KI + Finnish owner docs updated in the same change.

**Walkthrough Summary**:
- Resumed mid-task: implementation and docs were already in the working tree; ran `npm run check` (green) and corrected the plan's whitelist count to 82.
- Change review round 1: 2 low findings — stale `commands` text (fixed, golden updated) and docs overstating `own rules` provenance (reworded in 4 files); round 2: no findings.

**Evidence**:
- Verified: `npm run check` — tsc, eslint, prettier, 663/663 tests — command output this session.
- Verified: change review round 2 no findings — `.agents/reports/verification-findings.md` read this session.
- Verified: `whitelistRules` on the repo file returns 82 rules — node one-liner this session; the plan's owner-test expectation corrected to `whitelist · 82`.
- Unverified: live `inspect nxd_markus` output on `mini` — owner test step after push.

**Current Status / TODOs**:
- [x] Implementation + KI/manual/`commands` updates
- [x] Local `npm run check` green
- [x] Change review (#1: 2 low findings, fixed; #2: no findings)
- [ ] Commit + push (owner approval)
- [ ] Owner deploy on `mini` + the plan's 2 "Test it yourself" steps

**Blockers**: None
**Files Modified**: `commands/checks/inspect.ts`, `core/system/command-list.ts`, `tests/commands/checks/inspect.test.ts`, `tests/core/system/command-list.test.ts`, `docs/ki/core/01-shared-core.md`, `docs/ki/server/02-profiles-and-filtering.md`, `docs/ki/server/05-monitoring-and-cli.md`, `docs/manual/01-manual.md`, `docs/manual/02-reference.md`, `docs/manual/03-troubleshooting.md`, `docs/work-log.md`
**Plan**: `.agents/plans/2026-11-25-inspect-whitelist-split.md`
**Git Context**: uncommitted on `main` over `b420440`

**Cycle**: Started 2026-11-25 20:07; Finished -; Plan rounds -; Change rounds 2; Owner steps 0/2

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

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

## [2026-11-25 15:16] [nxd] [main] Add `set-threats` toggle + privacy-off defaults for new profiles

**Objective & Rationale**: make threat logging (`/var/lib/nxd-threats` lines with user+profile+name) user-configurable; new profiles start with it OFF (stats stays on by default). Existing users keep logging ON via `DEFAULT 0` migration.

**Implementation Plan Summary**:
- Add per-profile `threatlog_off` store flag, carried as users.cdb flags-byte bit1; dnsdist suppresses only the threat-log line, never the block.
- Add `set-threats <user> on|off` like `set-stats`; `off` deletes the user's lines from past threat-log day files, not today's.
- New profiles insert `statsOff: false` + `threatlogOff: true`; existing rows migrate to `threatlog_off=0`.
- Update inspect, command registration, KI docs and Finnish owner docs in the same change.

**Walkthrough Summary**:
- Store, cdb record, lifecycle, dnsdist Lua, command, inspect, links and tests are implemented; delete-profile now drops both stats and past-day threat lines.
- Fixtures gained the required flag; one wrong `usage` expected-row addition was removed after the full test run exposed it.
- Docs gained the command, privacy defaults, conditional threat logging, delete cleanup and corrected query-logging wording.
- Change review round 1 found 5 low documentation findings; all were fixed, round 2 had no findings.
- The change was deployed as `eaed8fd`; all four owner test steps passed.

**Evidence**:
- Verified: `npm run check` passed — typecheck, eslint, prettier check and 662/662 tests (command output this session).
- Verified: round-2 review report said no findings — report read this session.
- Verified: migration default, per-user fan-out, new-profile defaults, threat-file deletion, cdb bit1 round-trip and inspect goldens pass in the test run above.
- Verified: owner deploy output showed `deployed eaed8fd`; `file-check accept` saved the baseline and `check` passed — owner output this session.
- Verified: owner test outputs showed `threats · on`, `threats for nxd_markus: off`, `threats · off` and `threats for nxd_markus: on` — owner output this session.
- Unverified: live suppression of a real threat-log line while the flag is off — the approved owner tests did not create a threat block.

**Execution Rules**: deploy only through the repo deploy path; `server/dnsdist/dnsdist.conf` already carries the manifest `restart:dnsdist` post-action.

**Current Status / TODOs**:
- [x] Plan written; plan review rounds 1-2 done (7+1 findings, all fixed — see `.agents/reports/plan-review-set-threats.md`)
- [x] Implementation + docs/KI/manual updates listed in the plan
- [x] Local `npm run check` green
- [x] Change review (#1: 5 low findings, fixed; #2: no findings)
- [x] Commit + push (`eaed8fd add per-user threat logging toggle`)
- [x] Owner deploy on `mini` + the plan's 4 "Test it yourself" steps

**Blockers**: None
**Files Modified**: `commands/users/set-threats.ts`, `commands/checks/inspect.ts`, `core/{cdb/records.ts,dnsdist/stats.ts,profiles/lifecycle.ts,store/db.ts,system/command-list.ts,users/lifecycle.ts,users/users-cdb.ts}`, `server/{dnsdist/dnsdist.conf,links}`, `tests/` fixtures and coverage, `docs/ki/`, `docs/manual/`, `docs/work-log.md`
**Plan**: `.agents/plans/2026-11-25-set-threats.md`
**Git Context**: `eaed8fd add per-user threat logging toggle`; `main` synced with `origin/main`

**Verification Status**: Verified - No Issues
**Pushed**: Yes (eaed8fd)
**Deployed**: Yes (eaed8fd)
**Status**: Done

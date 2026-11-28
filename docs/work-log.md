## [2026-11-28 09:51] [nxd] [main] scan-domain whitelist precheck

**Objective & Rationale**: `scan-domain` should treat `nxd-whitelist` names as protected — a free "host is whitelisted" answer instead of a paid Devin scan or a pointless block proposal (allow already beats deny for those names).

**Implementation Plan Summary**:
- Plan `.agents/plans/scan-whitelist-precheck.md`; Medium mode, complexity 3/10, `check-plan.sh` passes, owner-approved.
- New `whitelisted` kind in `scanPrecheck` (`core/checks/scan-queue.ts`), checked before the blocklist/official/NXDOMAIN answers via `whitelistRules` (`||name^` = name+subdomains, bare name = exact).
- `scan-domain` prints `answer · host is whitelisted`; the worker drops queued rows that become whitelisted.
- Docs: KI core + server monitoring rows, whitelist Repo-checklist line, Finnish `02-reference.md` precheck sentence.

**Walkthrough Summary**:
- Answered two Direct questions first: unify whitelist vs scan "official" domains (keep the lists separate; the scan should respect the whitelist) and how a brand missing from `SCAM_BRANDS` gets added (manual verified code edit; roadmap 6c plans a bigger brand module).
- Surveyed the code/test/doc surface with two scout subagents, then wrote and got approval for the Medium plan.
- Implemented the approved plan as written: whitelist check first in `scanPrecheck`, `whitelisted` in both type unions, print branch + kind check in `scan-domain`, 4 new test cases, 4 doc files — no deviations.
- `npm run check` green after one prettier format fix; change review #1 (full-review): no findings.

**Evidence**:
- Verified: plan approved by owner — owner confirmation ("approved. save progress, continue in new session.").
- Verified: `npm run check` passes — typecheck, lint, prettier, 711/711 tests — command output this session.
- Verified: new tests pass — `node --test` on the two touched test files, 23/23 — command output this session.
- Verified: change review #1 no findings — `.agents/reports/verification-findings.md` this session.
- Verified: owner test after deploy — `sudo scan-domain nxd.fi` on mini printed `answer · host is whitelisted`, no json/review lines — owner-pasted output this session; deploy showed `deployed 6c9a3ec`.

**Execution Rules**: the whitelist check runs before the blocklist check (allow beats deny); a missing whitelist file changes nothing.

**Current Status / TODOs**:
- [x] Write, check and get owner approval for the implementation plan
- [x] Implement the whitelist precheck in `core/checks/scan-queue.ts` + `commands/checks/scan-domain.ts`
- [x] Add the new test cases (`tests/core/checks/scan-queue.test.ts`, `tests/commands/checks/scan-domain.test.ts`)
- [x] Update KI docs, the whitelist Repo-checklist line and the Finnish owner docs
- [x] Run local checks (`npm run check`) and the change review
- [x] Commit/push after owner approval; owner test after deploy: `sudo scan-domain nxd.fi` on mini → `answer · host is whitelisted`

**Blockers**: None

**Files Modified**: `core/checks/scan-queue.ts`, `commands/checks/scan-domain.ts`, `tests/core/checks/scan-queue.test.ts`, `tests/commands/checks/scan-domain.test.ts`, `docs/ki/core/01-shared-core.md`, `docs/ki/server/05-monitoring-and-cli.md`, `docs/ki/conventions.md`, `docs/manual/02-reference.md`, `docs/work-log.md` (this entry); `.agents/plans/scan-whitelist-precheck.md` (plan, scratch)
**Plan**: `.agents/plans/scan-whitelist-precheck.md` — approved, implemented, reviewed
**Git Context**: `6c9a3ec add whitelisted answer to scan-domain precheck`
**Cycle**: Started 2026-11-28 09:25; Finished 2026-11-28 09:51; Plan rounds -; Change rounds 1; Owner steps 1/1

**Verification Status**: Verified - No Issues
**Pushed**: Yes (6c9a3ec)
**Deployed**: Yes (6c9a3ec)
**Status**: Done

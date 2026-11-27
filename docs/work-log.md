## [2026-11-27 13:59] [nxd] [main] manual scam-domain scan plan

**Objective & Rationale**: plan the first implementation slice of roadmap item 6: scan one suspected scam domain manually, keep evidence reviewable, and block nothing automatically.

**Implementation Plan Summary**:
- Plan `.agents/plans/manual-scan-domain.md`; complexity 7/10, `check-plan.sh` passes, independent plan review done (2 rounds — 8 findings fixed, 0 left), owner-approved, not started.
- First slice: `scan-domain` on mini calls the Devin API directly, uses Fast mode, writes evidence under `/var/lib/nxd-scan/`, and prepares only a proposed threat-list line.
- Owner copies approved lines into `core/lists/custom/nxd-scamwatch.txt`, commits, pushes and deploys; no direct automatic blocklist commits.
- Later direction: prefer two Devin cloud sessions (fast/manual plus background), keep GitHub Actions filtering as fallback; Traficom RSS, `scan-reports` and `core/scamwatch` are later work.

**Walkthrough Summary**:
- Updated the zero-day decision report with the two-lane scanner, manual review gate, automatic triggers, seven-day campaign watch and permanent brand watch; committed locally as `7b220a3` and `1deb19d`.
- Gathered command, secret, list-pipeline and Devin API facts; verified the v3 create-session fields and response shape from current Devin documentation.
- Drafted the manual-scan implementation plan and validated it with `check-plan.sh`.
- Design discussion changed the continuation notes: reports stay outside git, the new custom list is `nxd-scamwatch.txt`, and the exact background-worker choice waits for real cost and scan-volume evidence.
- Resumed after a session break: the first plan-review run was lost with no report, so review round 1 ran fresh — 8 findings (2 medium, 6 low): the GitHub Actions contradiction in the owner part, the missing `docs/ki/core/01-shared-core.md` update, the unflagged list rename, wrong line citations, and three Manual Verification gaps; all fixed in the plan and confirmed fixed in round 2 (no findings).
- Owner approved the plan; implementation continues in a new session.

**Evidence**:
- Verified: owner chose `scan-domain` only for the first implementation — owner answer in the planning session.
- Verified: owner prefers two Devin cloud sessions over GitHub Actions when possible — owner confirmation in the planning session.
- Verified: `.agents/plans/manual-scan-domain.md` passes `check-plan.sh` — command output this session.
- Verified: plan review round 1 found 8 findings and round 2 confirmed all fixed with no new findings — `.agents/reports/plan-review-manual-scan-domain.md` and `-r2.md` read this session.
- Verified: owner approved the plan — owner message this session.
- Verified: `main` is ahead of origin by 2 commits (`7b220a3`, `1deb19d`) — `git status -sb` this session.
- Verified: Devin v3 create-session supports `devin_mode: fast`, `memory_enabled`, `resumable`, `structured_output_required` and `structured_output_schema`; get-session responses carry status, status detail, structured output and session URL — vendor documentation read in the planning session.
- Unverified: exact free concurrent-session and monthly-use limits — check the Devin account/API terms before depending on them.
- Unverified: exact official domains for the seed brand table — verify each from an official source during implementation.
- Unverified: real detection accuracy and scan volume — measure after implementation.

**Execution Rules**: no automatic commit, push or DNS/blocklist change; reports and raw scan evidence stay outside the repo; server repo copy remains read-only; owner approval is the first-version safety gate.

**Current Status / TODOs**:
- [x] Update decision report with first-version direction and seven-day campaign watch
- [x] Choose manual `scan-domain` as the first implementation slice
- [x] Draft and validate `.agents/plans/manual-scan-domain.md`
- [x] Finish independent plan review and fix findings
- [x] Ask owner to approve the plan
- [ ] Implement the approved plan
- [ ] Push the existing two decision-report commits

**Blockers**: None

**Files Modified**: `docs/plans/decisions/2026-11-27-zero-day-scam-detection.md`, `docs/plans/roadmap.md`, `docs/work-log.md`, `docs/work-log-archive/2026-11.md`; scratch: `.agents/plans/manual-scan-domain.md`, `.agents/reports/plan-review-manual-scan-domain{,-r2,-delta}.md`
**Plan**: `.agents/plans/manual-scan-domain.md` — approved, not started
**Git Context**: nxd `main` — `7b220a3` record zero-day scanner first-version direction, `1deb19d` set campaign watch to seven days; both unpushed
**Cycle**: Started 2026-11-27 13:33; Finished -; Plan rounds 2; Change rounds -; Owner steps -

**Verification Status**: Reviewed (docs) - no open findings
**Pushed**: No
**Deployed**: Not needed
**Status**: In progress

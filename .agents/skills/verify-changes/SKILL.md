---
name: verify-changes
description: >-
  Review and verify code or config changes (goal match, bugs, regressions, security, style) in an
  independent subagent that can run tests. The review step for any change outside docs/, .agents/ and *.md
  (docs/workflow.md REVIEW). Outputs findings as a markdown file with reproduction steps,
  suggested fixes, and style violations.
---

# Verify Code Changes

## Run it independently (read first)

The agent that made the change should not verify it: it shares the assumptions it made while working.

- **You made the change in this session:** do not verify it yourself. If the tool has a subagent that can run commands (in Devin: `subagent_general`), start it in the foreground with only: the task goal (one or two lines), the changed files (`git status --short`), and this instruction, word for word: "You are the verifier. Read `.agents/skills/verify-changes/SKILL.md` and follow its Ground rules and Procedure exactly; skip the section 'Run it independently'. Do not edit any file except `.agents/reports/verification-findings.md`; tests run only in a temp copy (`docs/workflow.md` TESTS)." Then give the owner its report unedited, run the `save-progress` skill to record the Verification Status, and record the review: `.agents/scripts/review-gate.sh --mark` (the Stop hook then lets you finish; edit any file after this → verify again).
- **No such subagent:** tell the owner to run this skill in a new session (ideally with a different model), and stop.
- **You are the verifier subagent, or this session did not make the change:** skip this section and continue below.

## Ground rules (read first)

- What to look for depends on the kind of code in the changed files. Pick from the matching list, skip what cannot apply, and do not mention skipped items in the report:
  - Shell scripts and config files: shell and config bugs, command injection, secrets, file permissions. Not SQL injection, event listeners or circular references.
  - Backend or API code: input validation on every entry point, authentication and ownership checks (a user reaches only their own data), SQL and command injection, sessions, CSRF and CORS, secrets or personal data in logs, unhandled errors and promise rejections, new dependencies and the lock file.
  - Frontend code: XSS (raw HTML binding, bypassed sanitizing), secrets or tokens in browser storage or the bundle, subscriptions, listeners and timers that are never cleaned up, API errors that are not handled.
  - `docs/`, `.agents/`: facts, duplicates and language (Repo Checklist), no code checks.
- Goal check first: the change does what the task goal asks, and nothing extra. For every input the goal names, trace the code path and test it where you can, including combinations and order of inputs (an early `exit` or `return` can skip a later check). A behavior you could only trace, not run, goes under Evidence as not reproduced, with the exact command for the owner.
- Code that checks another file's output (test, validator, restore or health check): compare each expectation with the producing line (file:line). An expectation stricter than the source (required where the source writes it only if something exists and no consumer names it, non-empty where the source allows empty) → finding; a wholesale copy step names only its top folder. A check lowered (FAIL → note, or removed) on an unverified claim about the producer while a cited consumer needs it → finding. Copied knowledge without a Repo checklist line → finding (Low) (`docs/workflow.md` CODE: SOURCE-BOUND, COUPLING).
- New output that does not fit its neighbours (a label longer than the `printf` field width, different case or separators) → finding (`docs/workflow.md` CODE: FIT). A KI or owner-docs file that names something the change touched but was neither updated nor listed in the plan's docs section → finding (Low).
- New file in a new top-level folder, or away from its existing peers, without the owner's OK in the plan → finding (`docs/workflow.md` CODE: PLACEMENT).
- Domain rules come from that domain's KI modules (`docs/ki/<domain>/`) and `docs/ki/conventions.md`. Do not invent conventions the KIs do not state.
- A finding needs a changed line you read this session (file:line) and a concrete way it goes wrong. No finding without both.
- "No issues found" is a valid result. Never pad the report with generic advice, style opinions or praise to look thorough.
- Read-only apart from the findings file: do not fix anything while verifying.

## Procedure

1. **Identify changes** (report which set you verify):
   - The owner named a commit or range → exactly that (`git show <hash>`, `git diff <a>..<b>`)
   - Else staged changes (`git diff --staged --name-status`), else unpushed commits (`git fetch -q && git log @{upstream}..HEAD --name-status`; no upstream → ask for the base), else unstaged changes (`git diff --name-status`), else ask which files to verify

2. **Context**: the newest `docs/work-log.md` entry (objective, files, git context) and the plan file it names. Judge whether a change is intended against the goal, not against the log's claims.

3. **Analyze**: read each changed file and its callers or neighbours. Look for bugs, regressions (changed interfaces with callers not updated, changed behavior that something depends on) and security problems, using the Ground rules list for this kind of code.

4. **Repo checklist**:
   - Every line under `docs/ki/conventions.md` → Repo checklist (mistakes that have happened in this repo) that applies to the changed files
   - No secrets or private data in the diff (`docs/ki/conventions.md` → Secrets; grep long hex and base64 strings)
   - Docs changes (owner docs, `docs/ki/`): each changed fact checked against code (file:line); no section that duplicates an existing one
   - Language of the owner docs (`docs/ki/conventions.md` → Owner docs) in changed owner-docs files: read every added or changed sentence as a native speaker would. Every word must exist in that language (no words from another language, no invented forms), endings and verb forms must agree, no untranslated English, and the sentence must read naturally. Each problem → finding (low) with the corrected sentence. Under Checked, name each owner-docs file and the line range you language-checked; "facts checked" does not cover language.
   - Behavior change without matching KI/owner-docs update → finding (Low)
   - New dependency only if the task asked for it (`docs/workflow.md` CODE: ✗unrequested_deps), lock file updated in the same change, no dependency or build folders (`node_modules/`, `dist/`) in the diff

5. **Style**: compare with neighbouring files: naming, error handling, comments, output format (`docs/workflow.md` CODE: FIT). Only deviations from what the codebase does, not your preferences.

6. **Confirm each finding**:
   - Re-read the code; look for handling elsewhere in the call chain and for the same pattern used on purpose elsewhere; drop or downgrade false positives
   - Reproduce bugs where feasible: a minimal test in a temp dir with stubbed commands (`docs/workflow.md` TESTS). Never run anything that changes a system (`docs/ki/conventions.md` → Local checks "Never run")
   - Not reproducible here → say so under Evidence, with the command the owner can run

7. **Write `.agents/reports/verification-findings.md`** (create the folder if missing; git-ignored; never commit it):

   ```markdown
   # Code Verification Findings

   ## Summary
   - Files analyzed: <files>
   - Critical: <n> | High: <n> | Medium: <n> | Low: <n> | Style: <n>

   ## Findings
   ### <severity>: <title>
   - **Location**: <file:line>
   - **Problem**: <what goes wrong, concretely>
   - **Evidence**: <Reproduced: command + output | Not reproduced: why, and how the owner can check>
   - **Fix**: <minimal fix>

   ## Checked Without Findings
   - <file or checklist point you went through> (facts only, no praise; this shows coverage)
   - Language: <owner-docs file>:<lines> (one line per changed owner-docs file; omit if none changed)
   ```

   Severity: Critical = security hole, data loss, crash; High = major bug or regression; Medium = edge case, minor bug; Low = docs, small quality issue; Style = naming or formatting only. No findings → write "No issues found" and the Checked list.

8. **Finish**: report the counts by severity, the most serious findings and the file path. Verifier subagent: stop here; the parent records the result. Otherwise run the `save-progress` skill to record the Verification Status (its Finalize deletes the findings file), then `.agents/scripts/review-gate.sh --mark`.

This skill checks only what the change introduced; existing problems in infrastructure are for `scan-infra`.

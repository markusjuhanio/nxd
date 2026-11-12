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

- **You made the change in this session:** do not verify it yourself. If the tool has a subagent that can run commands (in Devin: `subagent_general`), start it in the foreground with only: the task goal (one or two lines), the changed files (`git status --short`), and this instruction, word for word: "You are the verifier. Read `.agents/skills/verify-changes/SKILL.md` and follow its Ground rules and Procedure exactly; skip the section 'Run it independently'. Do not edit any file except `verification-findings.md`; tests run only in a temp copy (`docs/workflow.md` TESTS)." Then give the owner its report unedited, run the `save-progress` skill to record the Verification Status, and record the review: `.agents/scripts/review-gate.sh --mark` (the Stop hook then lets you finish; edit any file after this → verify again).
- **No such subagent:** tell the owner to run this skill in a new session (ideally with a different model), and stop.
- **You are the verifier subagent, or this session did not make the change:** skip this section and continue below.

## Ground rules (read first)

- The lists in steps 3 and 5 are prompts, not requirements. Pick the items by the kind of code in the changed files, skip the ones that cannot apply to that code, and do not mention skipped items in the report:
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

1. **Identify Changes**:
   - Check for staged changes first: `git diff --staged --name-status`
   - If staged changes exist, verify those (user is about to commit)
   - If the owner names a commit or range, verify exactly that (`git show <hash>`, `git diff <a>..<b>`)
   - If no staged changes, check unpushed commits: `git fetch -q && git log @{upstream}..HEAD --name-status` (no upstream branch: ask the owner which base to compare against)
   - If no staged changes and no recent commits, check unstaged changes: `git diff --name-status`
   - If still no changes detected, ask the user which files/directories to verify
   - Report to user what changes are being verified (staged commits, unstaged, etc.)

2. **Load Context from Work Log** (if available):
   - Check if `docs/work-log.md` exists
   - If it exists, read the most recent entry to understand:
     - What task/objective was being worked on
     - Which files were modified in the last session
     - Any specific constraints or execution rules to follow
     - Git context (commits, branch info) from the last session
   - Use this context to better understand the intent behind changes
   - Consider the objective when evaluating if a change is intentional or a bug

3. **Analyze Code Quality**:
   - Read the changed files to understand the modifications
   - Check for common bug patterns:
     - Null/undefined reference errors
     - Off-by-one errors in loops
     - Unhandled exceptions
     - Race conditions in concurrent code
     - Resource leaks (file handles, connections, memory)
     - Incorrect error handling
   - Identify potential regressions:
     - Changes that could break existing functionality
     - Modified interfaces without updating callers
     - Changed behavior in dependent systems
   - Scan for security vulnerabilities:
     - SQL injection risks
     - XSS vulnerabilities
     - Command injection
     - Hardcoded secrets/credentials
     - Insecure deserialization
     - Missing input validation
     - Insecure direct object references
   - Check for memory leaks:
     - Unclosed resources (files, streams, connections)
     - Event listeners not removed
     - Circular references
     - Growing caches without cleanup
     - Timer/cleanup handlers not cleared

4. **Repo Checklist**:
   - Every line under `docs/ki/conventions.md` → Repo checklist (mistakes that have happened in this repo) that applies to the changed files
   - No secrets or private data in the diff (`docs/ki/conventions.md` → Secrets; grep long hex and base64 strings)
   - Docs changes (owner docs, `docs/ki/`): each changed fact checked against code (file:line); no section that duplicates an existing one
   - Language of the owner docs (`docs/ki/conventions.md` → Owner docs) in changed owner-docs files: read every added or changed sentence as a native speaker would. Every word must exist in that language (no words from another language, no invented forms), endings and verb forms must agree, no untranslated English, and the sentence must read naturally. Each problem → finding (low) with the corrected sentence. Under Checked, name each owner-docs file and the line range you language-checked; "facts checked" does not cover language.
   - Behavior change without matching KI/owner-docs update → finding (Low)
   - New dependency only if the task asked for it (`docs/workflow.md` CODE: ✗unrequested_deps), lock file updated in the same change, no dependency or build folders (`node_modules/`, `dist/`) in the diff

5. **Verify Code Style**:
   - Examine existing codebase patterns in related files
   - Check consistency with:
     - Naming conventions (variables, functions, classes)
     - Indentation and formatting
     - Comment style and placement
     - Import/require organization
     - Error handling patterns
     - Code structure and organization
   - Identify any violations of the established style

6. **Verify Findings**:
   - For each potential issue, re-read the relevant code sections
   - Check for mitigating factors:
     - Related code that handles the concern
     - Library/framework behaviors that address the issue
     - Context-specific requirements that justify the pattern
     - Error handling or validation elsewhere in the call chain
   - Search for similar patterns in the codebase to see if this is intentional
   - Consider the operational context (e.g., performance vs. security trade-offs)
   - Remove or downgrade issues that are false positives or intentional design choices
   - Adjust severity if the actual impact is lower than initially assessed
   - Ensure findings are real issues, not misunderstandings of the code
   - **CRITICAL**: For any bug, memory leak, or runtime issue, attempt to reproduce it:
     - Create a minimal test case if feasible, in a temp directory with stubbed commands
     - Never run anything that changes a system (`docs/ki/conventions.md` → Local checks "Never run"; deploy scripts, migrations, anything with `sudo` or a service restart); use the local checks listed there, or the stub test
     - Run the code or test to verify the issue actually occurs
     - Only report findings that can be demonstrated to exist
     - If reproduction is not possible (e.g., requires specific environment), clearly state this limitation

7. **Generate Findings Report**:
   - Create a markdown file named `verification-findings.md` in the project root (git-ignored; never commit it)
   - Structure the report as follows:

   ```markdown
   # Code Verification Findings

   ## Summary
   - Files analyzed: <list of files>
   - Total issues found: <number>
   - Critical: <number> | High: <number> | Medium: <number> | Low: <number> | Style: <number>

   ## Critical Issues
   ### <Issue Title>
   - **File**: <file path>
   - **Location**: <line numbers or function name>
   - **Severity**: Critical
   - **Type**: <Bug/Security/Memory Leak/Regression>
   - **Description**: <detailed explanation>
   - **How to Reproduce**: <steps to trigger the issue>
   - **Evidence**: <Reproduced: command + output | Not reproduced: why, and how the owner can check>
   - **Suggested Fix**: <minimal, simple fix - keep it concise>
   - **Code Reference**: <ref_snippet for the problematic code>

   ## High Severity Issues
   <same format as above>

   ## Medium Severity Issues
   <same format as above>

   ## Low Severity Issues
   <same format as above>

   ## Code Style Violations
   ### <Style Issue>
   - **File**: <file path>
   - **Location**: <line numbers>
   - **Violation**: <description of style issue>
   - **Expected Style**: <what the codebase uses>
   - **Current Code**: <ref_snippet>
   - **Suggested Change**: <minimal, simple correction>

   ## Checked Without Findings
   - <file or checklist point you went through> (facts only, no praise; this shows coverage)
   - Language: <owner-docs file>:<lines> (one line per changed owner-docs file; omit if none changed)
   ```

8. **Severity Guidelines**:
   - **Critical**: Security vulnerabilities, data loss risks, crashes
   - **High**: Memory leaks, major bugs, significant regressions
   - **Medium**: Minor bugs, edge cases, potential issues
   - **Low**: Code quality improvements, minor style issues
   - **Style**: Pure formatting/naming inconsistencies

9. **Output Confirmation**:
   - Report the number of issues found by severity
   - Provide the path to the findings file
   - Briefly highlight the most critical issues
   - Ask if the user wants to proceed with fixes
   - Note that this verification-findings.md file is used by save-progress to set the Verification Status (and by its Finalize procedure, which deletes it)
   - Verifier subagent: stop here; the parent records the result. Otherwise run the `save-progress` skill now to record the Verification Status, then `.agents/scripts/review-gate.sh --mark`

## Notes

- Always read related files to understand the existing codebase patterns before judging style
- Use ref_snippet tags to reference specific code locations
- Provide actionable, specific suggestions for each issue
- Consider the context and intent of changes when flagging issues
- If no issues are found, still generate a report stating "No issues found"
- List what you checked without findings, so the owner sees the coverage; do not add praise
- ALWAYS verify findings before reporting to avoid false positives
- Check for related code, framework behaviors, and intentional design choices
- When suggesting fixes, keep them minimal and simple - avoid over-engineering solutions
- This skill checks ONLY NEWLY introduced bugs from recent git changes
- Use scan-infra to check for EXISTING bugs and security issues in infrastructure
- Loads context from docs/work-log.md (if available) to understand the objective and intent behind changes
- Use save-progress skill to document work context for future verification sessions

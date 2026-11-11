---
name: verify-changes
description: >-
  Verify code changes for bugs, regressions, memory leaks, security vulnerabilities,
  and code style compliance. Outputs findings as a markdown file with reproduction steps,
  suggested fixes, and style violations.
---

# Verify Code Changes

## Ground rules (read first)

- The lists in steps 3 and 5 are prompts, not requirements. Pick the items by the domain of the changed files, skip the ones that cannot apply to that code, and do not mention skipped items in the report:
  - `dns/`: bash, Lua (dnsdist), config files, one HTML template. Shell and config bugs, command injection, secrets, file permissions. Not SQL injection, event listeners or circular references.
  - `api/` (planned: Node.js, Fastify, TypeScript, SQLite): input validation (a schema on every route), authentication and ownership checks (an account reaches only its own users and profiles), SQL and command injection (arguments passed to root scripts), session cookies, CSRF and CORS, secrets or customer domain names in logs, unhandled promise rejections, new dependencies and the lock file.
  - `clients/` (planned: web frontend): XSS (raw HTML binding, bypassed sanitizing), secrets or tokens in browser storage or the bundle, subscriptions, listeners and timers that are never cleaned up, API errors that are not handled.
  - `docs/`, `.agents/`: facts, duplicates and language (Repo Checklist), no code checks.
- Rules for `api/` and `clients/` come from their KI modules (`docs/ki/api/`, `docs/ki/clients/`) once those exist; until then from `docs/plans/api-v1.md`. Do not invent conventions the KIs or the plan do not state.
- A finding needs a changed line you read this session (file:line) and a concrete way it goes wrong. No finding without both.
- "No issues found" is a valid result. Never pad the report with generic advice, style opinions or praise to look thorough.
- Read-only apart from the findings file: do not fix anything while verifying.

## Procedure

1. **Identify Changes**:
   - Check for staged changes first: `git diff --staged --name-status`
   - If staged changes exist, verify those (user is about to commit)
   - If the owner names a commit or range, verify exactly that (`git show <hash>`, `git diff <a>..<b>`)
   - If no staged changes, check unpushed commits: `git fetch -q && git log origin/main..HEAD --name-status` (this repo commits straight to main, so `main..HEAD` is always empty)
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

4. **Repo Checklist** (bugs that have happened here):
   - New or moved file that must reach the server → a line in `dns/manifest` (owner, mode, action), and the manifest ends with a newline
   - New command → `dns/links` and the `commands` list; behavior change → `commands` text updated
   - Script messages lowercase, prompts `(y/n)` (`docs/ki/conventions.md`)
   - No secrets in the diff: real DoH paths, DoT names, tokens, keys, emails (grep long hex strings)
   - Docs changes (`docs/manual/`, `docs/ki/`): each changed fact checked against code (file:line); no section that duplicates an existing one; Finnish grammar in the manual (rules in the `update-docs` skill)
   - Behavior change without matching KI/manual update → finding (Low)
   - `api/` or `clients/` change: new dependency only if the task asked for it (`docs/workflow.md` CODE: ✗unrequested_deps), lock file updated in the same change, no `node_modules/` or `dist/` in the diff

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
     - Never run scripts that change a system (`deploy.sh`, user/profile scripts, anything with `sudo`, `systemctl`, `ufw`, `pihole`); use `bash -n`, `shellcheck` if installed, or the stub test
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
   - Note that this verification-findings.md file is used by save-progress to set the Verification Status (and by its Finalize procedure)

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

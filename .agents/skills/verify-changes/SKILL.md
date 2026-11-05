---
name: verify-changes
description: >-
  Verify code changes for bugs, regressions, memory leaks, security vulnerabilities,
  and code style compliance. Outputs findings as a markdown file with reproduction steps,
  suggested fixes, and style violations.
---

# Verify Code Changes

## Procedure

1. **Identify Changes**:
   - Check for staged changes first: `git diff --staged --name-status`
   - If staged changes exist, verify those (user is about to commit)
   - If no staged changes, check for recent commits on current branch:
     - Get current branch: `git branch --show-current`
     - Check commits not on main/master: `git log main..HEAD --name-status` (or compare to origin)
     - If unpushed commits exist, verify those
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

4. **Verify Code Style**:
   - Examine existing codebase patterns in related files
   - Check consistency with:
     - Naming conventions (variables, functions, classes)
     - Indentation and formatting
     - Comment style and placement
     - Import/require organization
     - Error handling patterns
     - Code structure and organization
   - Identify any violations of the established style

5. **Verify Findings**:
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
     - Create a minimal test case if feasible
     - Run the code or test to verify the issue actually occurs
     - Only report findings that can be demonstrated to exist
     - If reproduction is not possible (e.g., requires specific environment), clearly state this limitation

6. **Generate Findings Report**:
   - Create a markdown file named `verification-findings.md` in the project root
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

   ## Positive Findings
   - <any good practices observed>
   - <well-implemented features>
   ```

7. **Severity Guidelines**:
   - **Critical**: Security vulnerabilities, data loss risks, crashes
   - **High**: Memory leaks, major bugs, significant regressions
   - **Medium**: Minor bugs, edge cases, potential issues
   - **Low**: Code quality improvements, minor style issues
   - **Style**: Pure formatting/naming inconsistencies

8. **Output Confirmation**:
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
- Include both positive and negative findings to give balanced feedback
- ALWAYS verify findings before reporting to avoid false positives
- Check for related code, framework behaviors, and intentional design choices
- When suggesting fixes, keep them minimal and simple - avoid over-engineering solutions
- This skill checks ONLY NEWLY introduced bugs from recent git changes
- Use scan-infra to check for EXISTING bugs and security issues in infrastructure
- Loads context from docs/work-log.md (if available) to understand the objective and intent behind changes
- Use save-progress skill to document work context for future verification sessions

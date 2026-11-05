---
name: save-progress
description: >-
  Save current work progress to docs/work-log.md following the established format.
  Use when explicitly requested to save progress, before major context switches,
  or when completing significant work milestones.
---

# Save Progress to Work Log

## Procedure

1. **Gather Context**:
   - Collect the current task/objective being worked on
   - Identify the implementation plan or approach taken
   - Note any key decisions, blockers, or important observations
   - List current status and pending TODOs

2. **Determine Entry Header**:
   - Format: `## [YYYY-MM-DD HH:MM] [repo] [branch] <brief title>`
   - Use current date/time
   - Detect repo name from current directory (e.g., `nxd`)
   - Detect current git branch with `git rev-parse --abbrev-ref HEAD`
   - Create a concise, descriptive title for the work

3. **Structure the Entry**:
   Follow the exact format from existing entries in `docs/work-log.md`:

   ```markdown
   ## [YYYY-MM-DD HH:MM] [repo] [branch] <title>

   **Objective & Rationale**: <why this work is being done, the problem or goal>

   **Implementation Plan Summary**:
   - <key bullet points of the approach>
   - <technical decisions and architecture choices>
   - <specific implementation details>

   **Walkthrough Summary**:
   - <what was actually done during the session>
   - <issues encountered and how they were resolved>
   - <any unexpected behaviors or edge cases found>

   **Evidence**:
   - Verified: <claim> — <how: file read, command + result, owner confirmation>
   - Unverified: <assumption or untested claim> — <how to check it>

   **Execution Rules**: <any constraints or rules to follow for future work>

   **Current Status / TODOs**:
   - [x] <completed items>
   - [ ] <pending items>

   **Blockers**: <any blockers or dependencies; "None" if none>

   **Files Modified**: <list of files changed in this session, if any>
   **Git Context**: <relevant commit hashes, branch info, or "None if no commits">

   **Verification Status**: <check verification-findings.md and set to "Not Verified", "Verified - No Issues", "Verified - Issues Found", or "N/A">
   **Ready for PR**: <"Yes" if all TODOs complete AND verification passed with no critical/high issues, otherwise "No">
   ```

4. **Check Verification Status**:
   - Check if `verification-findings.md` exists in the project root
   - If it exists, read it to determine verification status:
     - If file doesn't exist or is older than the work session: set to "Not Verified"
     - If Critical or High severity issues found: set to "Verified - Issues Found"
     - If only Medium/Low/Style issues or no issues: set to "Verified - No Issues"
     - If no verification was relevant (e.g., no code changes): set to "N/A"
   - Determine "Ready for PR" status:
     - "Yes" only if: all TODOs are complete (no `[ ]` items) AND verification status is "Verified - No Issues"
     - "No" otherwise (pending TODOs, verification failed, or not verified)

5. **Write to Work Log**:
   - Read the current `docs/work-log.md` to understand the latest entry
   - Add the new entry at the top of the file (newest first)
   - Keep current state only (`docs/workflow.md` LOG): finished entries are archived, not deleted (step 6)
   - Preserve the exact formatting (spacing, bolding, list style)
   - Ensure markdown syntax is valid

6. **Archive Finished Entries** (keeps `docs/work-log.md` short, ~150 lines):
   - Run `.agents/scripts/archive-work-log.sh` (dry run). It lists entries with no open `- [ ]` item, except the newest entry
   - If `docs/work-log.md` is over ~150 lines or the dry run lists entries, show the list and ask the owner before running it with `--apply`
   - An open TODO in an old entry is never dropped silently: carry it into the newest entry, or mark it `[x]` with evidence or as dropped by the owner, then re-run
   - The script moves entries unchanged to `docs/work-log-archive/YYYY-MM.md` (newest first); do not copy entries by hand

7. **Output Confirmation**:
   - Confirm the entry was added
   - Show a brief summary of what was saved
   - If "Ready for PR" is "Yes", output "Task finalized" prominently
   - If "Ready for PR" is "No", briefly explain why (pending TODOs or verification issues)
   - Do not output the full entry (user can read the file)

## Format Guidelines

- **Objective & Rationale**: 1-2 sentences explaining the "why"
- **Implementation Plan Summary**: Bullet points of the planned approach, technical decisions
- **Walkthrough Summary**: What actually happened, issues, testing performed
- **Evidence**: Split claims into Verified (with how) and Unverified (with how to check). Never move a claim to Verified without a file read, command output or owner confirmation from this session
- **Execution Rules**: Any constraints or patterns to follow (can be "None changed")
- **Current Status / TODOs**: Checklist format with `[x]` for completed, `[ ]` for pending
- **Blockers**: Single line describing blockers or "None"
- **Files Modified**: List of files changed (for verify-changes context)
- **Git Context**: Commit hashes or branch info (for verify-changes context)
- **Verification Status**: Based on verification-findings.md: "Not Verified", "Verified - No Issues", "Verified - Issues Found", or "N/A"
- **Ready for PR**: "Yes" if all TODOs complete AND verification passed with no critical/high issues, otherwise "No"

## Notes

- Always read the existing work-log.md first to match the format exactly
- If no previous entries exist, create the file with the standard structure
- Keep entries concise but complete enough to resume work later
- Include git branch information to track which branch the work was on
- Verification Status is automatically determined by reading verification-findings.md
- Ready for PR is automatically set to "Yes" only when all TODOs are complete AND verification passed with no critical/high issues
- Use verify-changes skill before save-progress to ensure the verification status is accurate

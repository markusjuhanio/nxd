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

   **Execution Rules**: <any constraints or rules to follow for future work>

   **Current Status / TODOs**:
   - [x] <completed items>
   - [ ] <pending items>

   **Blockers**: <any blockers or dependencies; "None" if none>
   ```

4. **Write to Work Log**:
   - Read the current `docs/work-log.md` to understand the latest entry
   - Append the new entry at the top of the file (after any existing header)
   - Preserve the exact formatting (spacing, bolding, list style)
   - Ensure markdown syntax is valid

5. **Output Confirmation**:
   - Confirm the entry was added
   - Show a brief summary of what was saved
   - Do not output the full entry (user can read the file)

## Format Guidelines

- **Objective & Rationale**: 1-2 sentences explaining the "why"
- **Implementation Plan Summary**: Bullet points of the planned approach, technical decisions
- **Walkthrough Summary**: What actually happened, issues, testing performed
- **Execution Rules**: Any constraints or patterns to follow (can be "None changed")
- **Current Status / TODOs**: Checklist format with `[x]` for completed, `[ ]` for pending
- **Blockers**: Single line describing blockers or "None"

## Notes

- Always read the existing work-log.md first to match the format exactly
- If no previous entries exist, create the file with the standard structure
- Keep entries concise but complete enough to resume work later
- Include git branch information to track which branch the work was on

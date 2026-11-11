---
name: resume-task
description: >-
  Read docs/work-log.md to find a specific task entry and extract context for resuming work.
  Use when the user asks to continue a previous task, resume work, or needs context from
  the work log.
---

# Resume Task

## Procedure

1. **Read Work Log**:
   - Read the complete `docs/work-log.md` file (active entries only: newest entry + entries with open TODOs)
   - Parse all entries to understand the available tasks
   - Finished entries live in `docs/work-log-archive/YYYY-MM.md`. Do not read the archive by default

2. **Identify Target Entry**:
   - If the user specifies a task name, date, or description, search for the matching entry
   - If the user asks for "latest" or "current", find the most recent entry
   - If the user asks for "pending" or "incomplete", search for entries with uncompleted TODOs
   - If no specific criteria given, present the most recent entry with pending work

3. **Extract Context**:
   From the target entry, extract:
   - **Objective & Rationale**: The goal and motivation
   - **Implementation Plan Summary**: The planned approach and architecture
   - **Walkthrough Summary**: What was already done
   - **Evidence**: What was verified last session and what was left unverified
   - **Execution Rules**: Any constraints or patterns to follow
   - **Current Status / TODOs**: Specifically identify uncompleted items (`[ ]`)
   - **Blockers**: Any blockers that need to be addressed
   - **Files Modified**: Which files were changed (for verify-changes context)
   - **Git Context**: Commit hashes or branch info (for verify-changes context)
   - **Verification Status**: Whether changes were verified and result
   - **Pushed / Deployed / Status**: Whether the commits are pushed, deployed, and the task finalized

4. **Present Resume Context**:
   Output a structured summary that enables immediate resumption:

   ```markdown
   ## Resuming: <entry title>
   <date and branch info>

   **Objective**: <objective from the entry>

   **What Was Done**:
   <walkthrough summary>

   **Current Status**:
   <implementation plan summary if relevant>

   **Pending TODOs**:
   - [ ] <first unchecked item>
   - [ ] <second unchecked item>
   ...

   **Unverified from last session**: <Evidence → Unverified items or "None">

   **Blockers**: <blockers or "None">

   **Execution Rules**: <rules or "None">

   **Files Modified**: <files changed in the session>
   **Git Context**: <commit hashes or branch info>
   **Verification Status**: <status>
   **Pushed / Deployed / Status**: <values from the entry>
   ```

5. **Archive Lookup** (only when the target is not in `docs/work-log.md`, e.g. an older date or a finished task):
   - List headers only: `grep -n '^## \[' docs/work-log-archive/*.md`
   - Or search by keyword: `grep -n -i '<keyword>' docs/work-log-archive/*.md`
   - Read only the matching entry: from its header line to the line before the next `## [` header (use offset/limit), never whole archive files
   - Archived entries are finished history; pending work is always in `docs/work-log.md`

6. **Search Modes**:
   - By title: Match partial string in entry header
   - By date: Match YYYY-MM-DD in header
   - By keyword: Search within Objective, Implementation, or TODOs
   - Latest: Most recent entry by date
   - Pending: Entries with any unchecked `[ ]` items

## Usage Examples

- "resume the latest task"
- "continue work on the login refactor"
- "what's pending from yesterday"
- "resume task from 2026-10-29"
- "show me what's left on the API work"
- "is the last task deployed and done?"

## Notes

- Always read the full work-log.md to ensure context is complete; the archive only on demand (step 5)
- The log is a record of past claims, not proof of current state: before acting on it, check the files and commits it names (`git log`, `git diff`, read the file). If the code disagrees with the log, report the mismatch instead of trusting the log
- When multiple entries match, present options to the user
- Focus on actionable next steps from the TODOs
- Include enough context so the user can continue without re-reading the log
- If the requested task is fully complete (all TODOs checked), note that and suggest the next incomplete entry
- The Files Modified and Git Context fields are used by verify-changes to understand what was changed
- Verification Status indicates if verify-changes was run and the result
- Status "Done" means the Finalize procedure in save-progress ran (pushed, deployed if needed, TODOs closed)

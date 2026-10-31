---
name: task-resumer
description: >-
  Read docs/work-log.md to find a specific task entry and extract context for resuming work.
  Use when the user asks to continue a previous task, resume work, or needs context from
  the work log.
---

# Task Resumer

## Procedure

1. **Read Work Log**:
   - Read the complete `docs/work-log.md` file
   - Parse all entries to understand the available tasks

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
   - **Execution Rules**: Any constraints or patterns to follow
   - **Current Status / TODOs**: Specifically identify uncompleted items (`[ ]`)
   - **Blockers**: Any blockers that need to be addressed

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

   **Blockers**: <blockers or "None">

   **Execution Rules**: <rules or "None">
   ```

5. **Search Modes**:
   - By title: Match partial string in entry header
   - By date: Match YYYY-MM-DD in header
   - By keyword: Search within Objective, Implementation, or TODOs
   - Latest: Most recent entry by date
   - Pending: Entries with any unchecked `[ ]` items

## Usage Examples

- "resume the latest task"
- "continue work on privacy plan"
- "what's pending from yesterday"
- "resume task from 2026-10-29"
- "show me what's left on the Pi-hole work"

## Notes

- Always read the full work-log.md to ensure context is complete
- When multiple entries match, present options to the user
- Focus on actionable next steps from the TODOs
- Include enough context so the user can continue without re-reading the log
- If the requested task is fully complete (all TODOs checked), note that and suggest the next incomplete entry

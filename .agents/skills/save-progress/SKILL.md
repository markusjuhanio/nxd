---
name: save-progress
description: >-
  Save current work progress to docs/work-log.md following the established format,
  or finalize a finished task (pushed, deployed, archived). Use when explicitly requested
  to save progress, before major context switches, when completing significant work
  milestones, or when the owner says "finalize", "viimeistele" or "task is done".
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
   - Date and time from `date '+%F %H:%M'` (never guess)
   - Detect repo name with `basename "$(git rev-parse --show-toplevel)"`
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
   **Plan**: <path of this task's plan file (e.g. `.agents/plans/2026-11-11-login-refactor.md`), or "None">
   **Git Context**: <relevant commit hashes, branch info, or "None if no commits">

   **Verification Status**: <check verification-findings.md and set to "Not Verified", "Verified - No Issues", "Verified - Issues Found", or "N/A">
   **Pushed**: <"Yes (<short hash>)" if `git status -sb` shows nothing ahead of origin, "With this commit" for a one-commit finish (see Finalize), "N/A" if the repo has no remote, otherwise "No">
   **Deployed**: <"Yes (<version or hash>)" only from owner-provided output of the confirm command (`docs/ki/conventions.md` → Deploy), "Not needed" for changes outside the paths that need a deploy or when Deploy is `none`, otherwise "No">
   **Status**: <"In progress" or "Done" (Done only via the Finalize procedure)>
   ```

4. **Check Verification Status**:
   - Check if `verification-findings.md` exists in the project root
   - If it exists, read it to determine verification status:
     - If file doesn't exist or is older than the work session: set to "Not Verified"
     - If Critical or High severity issues found: set to "Verified - Issues Found"
     - If only Medium/Low/Style issues or no issues: set to "Verified - No Issues"
     - If no verification was relevant (e.g., no code changes): set to "N/A"
   - Determine "Pushed": run `git status -sb`; "Yes (<hash>)" only when the branch is not ahead of origin and the tree is clean
   - Determine "Deployed": never assume; use only output the owner pasted this session from the confirm command in `docs/ki/conventions.md` → Deploy, and only when it shows the pushed commit or version is the deployed one

5. **Write to Work Log**:
   - Read the current `docs/work-log.md` to understand the latest entry
   - Same task as the newest entry (same objective, work continues): update that entry in place (new time in the header, merged Walkthrough, Evidence and TODOs) instead of adding a second entry for it. New task: add the new entry at the top of the file (newest first)
   - Never copy an open `[ ]` item into two entries
   - Keep current state only (`docs/workflow.md` LOG): finished entries are archived, not deleted (step 6)
   - Preserve the exact formatting (spacing, bolding, list style)
   - Ensure markdown syntax is valid
   - No secrets or private data (`docs/ki/conventions.md` → Secrets): never write real tokens, passwords, keys or emails; describe them ("rotated the API token of service X")

6. **Archive Finished Entries** (keeps `docs/work-log.md` short, ~150 lines):
   - Run `.agents/scripts/archive-work-log.sh` (dry run). It lists entries with no open `- [ ]` item, except the newest entry
   - If `docs/work-log.md` is over ~150 lines or the dry run lists entries, show the list and ask the owner before running it with `--apply`
   - An open TODO in an old entry is never dropped silently: carry it into the newest entry, or mark it `[x]` with evidence or as dropped by the owner, then re-run
   - The script moves entries unchanged to `docs/work-log-archive/YYYY-MM.md` (newest first); do not copy entries by hand

7. **Output Confirmation**:
   - Confirm the entry was added
   - Show a brief summary of what was saved
   - If Status is "Done", output "Task finalized" prominently
   - Otherwise briefly say what is missing (open TODOs, not pushed, not deployed, unverified)
   - Do not output the full entry (user can read the file)

## Finalize (owner says "finalize", "viimeistele", "task is done")

Marks the newest work-log entry done after checking it really is. Stop at the first failed check, say what is missing and wait.

1. **Git**: `git status -sb` → clean tree and not ahead of origin. Otherwise list uncommitted or unpushed changes; committing and pushing follow `docs/ki/conventions.md` → Git
2. **TODOs**: no `[ ]` left in the entry. For each open item ask the owner: done (needs evidence from this session), carry to a new entry, or drop (owner's words recorded)
3. **Deploy**: if the commits touch paths that need a deploy (`docs/ki/conventions.md` → Deploy), ask the owner for the output of the confirm command listed there and require that it shows the pushed commit or version as deployed. Changes outside those paths, or Deploy `none`: "Not needed"
4. **Outside verification**: every change that can only be checked outside the workspace (server, production, external service) has owner-provided output under Evidence → Verified; otherwise ask for it (one step at a time)
5. **Record**: set Pushed, Deployed, Verification Status and `**Status**: Done` in the entry; Git Context lists the commits (short hash + subject from `git log --oneline`). Then delete the scratch files: `verification-findings.md` (its result now lives in the entry, and a stale copy would be misread as the next task's result) and the plan file named under **Plan** if it is inside `.agents/plans/` (a plan file kept by the tool outside the repo is left alone)
6. **Archive**: run `.agents/scripts/archive-work-log.sh` (dry run) and ask before `--apply`. The newest entry always stays in `docs/work-log.md`; a finished newest entry is archived on the next save, when a newer entry exists
7. **Commit**: propose a commit message for the work-log change and wait for the owner; commit and push per `docs/ki/conventions.md` → Git

Ask one question per message: the archive question (step 6) and the commit message (step 7) are separate turns.

**One-commit finish**: when Deploy is "Not needed", no `[ ]` is left and no outside verification is pending, record the entry as finished before the task's own commit, so no second commit is needed: Pushed "With this commit", Deployed "Not needed", Status "Done", then scratch-file cleanup (step 5), archive (step 6) and the commit (step 7) as usual. After the push, confirm it in chat from `git status -sb`; the entry is not edited again.

## Format Guidelines

- **Objective & Rationale**: 1-2 sentences explaining the "why"
- **Implementation Plan Summary**: Bullet points of the planned approach, technical decisions
- **Walkthrough Summary**: What actually happened, issues, testing performed
- **Evidence**: Split claims into Verified (with how) and Unverified (with how to check). Never move a claim to Verified without a file read, command output or owner confirmation from this session
- **Execution Rules**: Any constraints or patterns to follow (can be "None changed")
- **Current Status / TODOs**: Checklist format with `[x]` for completed, `[ ]` for pending
- **Blockers**: Single line describing blockers or "None"
- **Files Modified**: List of files changed (for verify-changes context)
- **Plan**: The plan file of a Planned task, so Finalize can delete it
- **Git Context**: Commit hashes or branch info (for verify-changes context)
- **Verification Status**: Based on verification-findings.md: "Not Verified", "Verified - No Issues", "Verified - Issues Found", or "N/A"
- **Pushed / Deployed / Status**: see step 3; branch and push policy in `docs/ki/conventions.md` → Git

## Notes

- Always read the existing work-log.md first to match the format exactly
- If no previous entries exist, create the file with the standard structure
- Keep entries concise but complete enough to resume work later
- Include git branch information to track which branch the work was on
- Verification Status is automatically determined by reading verification-findings.md
- Status "Done" is set only by the Finalize procedure, never on a plain save
- Use verify-changes skill before save-progress to ensure the verification status is accurate

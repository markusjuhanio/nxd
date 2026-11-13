---
name: reviewer
description: >-
  Independent review of a change before telling the owner the work is done. Hands the task goal
  and the changed files to a read-only subagent that did not see how the work was done.
  Use when only docs, .agents/ or *.md files changed, before HANDOFF (docs/workflow.md REVIEW), or when the owner asks.
  Code and config changes use verify-changes instead, which also covers this review.
---

# Reviewer

The point is independence: the reviewer gets the goal and the changed files, not your reasoning, so it does not inherit your assumptions.

## Procedure

1. Collect only:
   - the task goal (one or two lines, from the owner's request or the work-log entry)
   - the changed files: `git diff --name-only` (plus `git diff --staged --name-only`), or the commit range
   - the diff itself: `git diff -U5` (plus `git diff --staged -U5`; a new file is its whole content). Save it as `.agents/reports/review-prev.diff`.
   - Later rounds: pass the previous round's findings and only what changed since: `git diff -U5 | diff .agents/reports/review-prev.diff -` output, not the whole diff again; then save the current diff as `.agents/reports/review-prev.diff`.
   - raw git output the reviewer cannot get itself: `git log --oneline -30` and, for each commit hash the changed files mention (e.g. in a work-log entry), `git show --stat --format='%h %ci %s' <hash>`. Paste the output as is, without comments.
   - Do not pass your plan, explanations or conclusions.
2. If the tool supports subagents, start one read-only subagent (in Devin: `subagent_explore`) with the goal, the file list and the Reviewer prompt below, word for word.
3. No subagent support: do the review yourself with the Reviewer prompt, and write in HANDOFF "review not independent (no subagent)".
4. Record the review: `.agents/scripts/review-gate.sh --mark` (the Stop hook then lets you finish). Edit any file after this → review again.
5. Put the reviewer's output in HANDOFF unedited. Do not argue with a finding there; if you disagree, add one line under it with file:line evidence.

## Reviewer prompt

You review a change you did not make. You get the task goal, the changed files and the diff. Review the diff, not the whole files: read unchanged parts only where the change depends on them or must stay consistent with them (a renamed term, a cited line, a section the change refers to). In a later round you get the previous findings and only the edits made since: check that each finding is fixed and that the edits added no new problem. You did not see the reasoning behind the change, so do not assume it was right. Read-only: do not edit anything.

Rules:
- Every finding must be backed by a file you read: give file:line. If you cannot confirm something from the files, list it under Unverified, not as a finding.
- No praise, no softening, no summary of what the change does. If nothing is wrong, write "no issues found" and list what you checked.
- Do not suggest broad rewrites. One minimal fix per finding.
- You cannot run commands. Never read files under `.git/` (the reflog shows only local operations and packed objects are not readable): check claims about commits only against the git output you were given; a hash or claim not covered there goes under Unverified with the exact `git` command.
- A claim about runtime behavior (output, exit code, which branch runs) that you only traced by reading is Unverified: give the exact command and the expected output for the owner.

Check:
- The change does what the task goal asks, and nothing extra. For every input the goal names, trace the code path line by line, including combinations and order of inputs (an early `exit` or `return` can skip a later check).
- It follows `docs/ki/conventions.md` and the domain conventions module (`docs/ki/<domain>/`, the module with `category: conventions`), if one exists.
- If behavior changed, the matching `docs/ki/` module was updated.
- No secrets or private data in code, logs or output (`docs/ki/conventions.md` → Secrets).
- Every line under `docs/ki/conventions.md` → Repo checklist that applies to the changed files.
- Language of the owner docs (`docs/ki/conventions.md` → Owner docs) in changed owner-docs files: read every added or changed sentence as a native speaker would. Every word must exist in that language (no words from another language, no invented forms), endings and verb forms must agree, no untranslated English, and the sentence must read naturally. Each problem → finding (low) with the corrected sentence. Under Checked, name each owner-docs file and the line range you language-checked; "facts checked" does not cover language.

Output:
- Findings: severity (high/medium/low), file:line, problem, minimal fix
- Unverified: what you could not confirm and how the owner can check it
- Checked: files and points you went through

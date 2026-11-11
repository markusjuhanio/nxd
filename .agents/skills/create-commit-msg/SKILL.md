---
name: create-commit-msg
description: >-
  Inspect git changes and output only a concise commit message. Never stages or commits.
  Use when the user requests a commit message, e.g. "give commit msg", "anna commit msg",
  "suggest commit message", or asks what commit message to use.
---

# Create Commit Message

## Rules

- READ-ONLY: use only `git diff --staged`, `git diff`, `git status --short` and `git log --oneline -10`.
- ✗`git add`, `git commit`, `git reset`, `git stash`, `git restore` or any other command that changes the index, working tree or history. The owner stages and commits.

## Procedure

1. Inspect staged changes: `git diff --staged --name-status` and `git diff --staged`.
   If nothing is staged, use the unstaged changes instead (`git status --short`, `git diff`).
2. Match the repo's style from `git log --oneline -10` (short, imperative, lowercase, e.g. `add ...`, `fix ...`, `update ...`). No history yet: use `docs/ki/conventions.md` → Git (commit style).
   Subject 50–72 characters at most, one line: no body, no trailers (`Co-Authored-By` etc.). No fluff or explanation.
3. Output ONLY the raw commit message line: no commentary, code blocks, backticks, headings or announcements before or after it.

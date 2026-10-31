---
name: create-commit-msg
description: >-
  Inspect staged git changes and generate a concise, conventional commit message.
  Use when the user requests a commit message, e.g. "give commit msg", "suggest commit message",
  or asks what commit message to use for staged changes.
---

# Create Commit Message

## Procedure

1. Inspect staged files and diff:
   ```bash
   git diff --staged --name-status
   git diff --staged
   ```
   If no changes are staged, inspect unstaged changes with `git status --short` and notify the user to stage the target files or suggest based on modified working tree.

2. Identify scope and type:
   - Match repo style: short, imperative, lowercase or conventional (`<type>(<scope>): <summary>` or imperative phrase like `add ...`, `fix ...`, `update ...`).
   - Limit subject to 50-72 characters.
   - Omit fluff, explanations, or meta narration.

3. Output strictly the single commit message line.
   Do not add commentary, code blocks, backticks, headings, or explanation.
   Output ONLY the raw commit message text.


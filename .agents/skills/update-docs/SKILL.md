---
name: update-docs
description: >-
  Sync the owner docs (location and language in docs/ki/conventions.md → Owner docs) with the current KIs (docs/ki/) and codebase.
  Use after behavior changes, when the owner asks to update the docs or manual, or after sync-kis.
  ALL content written to the owner docs MUST be in the language set there.
---

# Owner Docs Sync (`update-docs`)

The owner docs are the human-readable documentation the project owner reads. Their location, language, file list and style are set in `docs/ki/conventions.md` → Owner docs. Read that section first; its extra rules apply on top of the rules below.

- Owner docs is `none`: stop and say so.
- Owner docs are set but the files do not exist yet: propose a file list and an outline per file, and wait for the owner. Do not write before approval.

Source of truth order: KI Specs (docs/ki/) > Source Code > owner docs. The owner docs follow the KIs; never the other way round.

## Rules

- Language: only the language set in Owner docs. KIs are in English; translate, do not copy English text into docs written in another language. Commands, paths, config keys and proper names stay as written.
- Secrets: never write secrets or private data (`docs/ki/conventions.md` → Secrets). Example values must be invented.
- Style: as set in Owner docs. Default: concise but clear, with worked examples that show how things behave in practice. Commands and paths in backticks; multi-line commands in fenced code blocks so they can be copied whole.
- Structure: keep the existing files, section order and headings. Add a section only for something new (e.g. a new domain); place it next to the related section.
- Edits: minimal and section-scoped. Change only what the code or KIs changed; do not reword sections that are still correct.
- No duplicates: before writing, grep all owner-docs files for the topic's key terms (command names, config keys, feature names). If the topic already has a section, extend or fix that section; never add a parallel list or section that repeats it. New text goes at the end of the related section, never between paragraphs that belong together.
- Order and behavior of external software (servers, frameworks, libraries): state a sequence or rule only if it is in the source, a KI, or the existing owner docs. Do not reconstruct it from memory.
- Terms: use the names and terms of the installed versions.
- Commands must run as written: include the path for scripts that are not on PATH and say where to run them (e.g. repo root on the Mac, on the server).

## Procedure

1. Find what changed:
   - `git log --stat` and `git diff` since the last commit that touched the owner docs (`git log -1 --format=%H -- <owner docs path>`).
   - Read the affected KI modules in `docs/ki/` and the changed source files.
2. Map each change to the files and sections it affects (e.g. a new command → the command reference and any quick-reference table; a changed limit → every place that states it; a new failure mode → troubleshooting).
3. For each affected section: read it, compare against the KI/code, and edit only the outdated lines. Every fact you write must come from a KI line or a source file you read this session; if you cannot confirm a fact, leave the old text and list it under Unverified.
4. Check:
   - No secrets (grep the diff for long hex strings and real-looking tokens).
   - Markdown tables: a `|` inside a cell is escaped as `\|`.
   - `git diff <owner docs path>` contains only the intended changes.
   - Re-read every changed paragraph in full: grammar and typos in the docs' language, labels that match their content, and no sentence elsewhere in the same section that now contradicts the new text.
5. Report: changed sections (one line each), and Unverified items with how the owner can check them. Do not paste the docs.

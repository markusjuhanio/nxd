---
name: update-docs
description: >-
<<<<<<< HEAD
  Sync the Finnish owner manual docs/manual/manual.md with the current KIs (docs/ki/) and codebase.
=======
  Sync the Finnish owner docs (docs/manual.md and its companion files) with the current KIs (docs/ki/) and codebase.
>>>>>>> refs/remotes/origin/main
  Use after behavior changes, when the owner asks to update the docs/manual, or after sync-kis.
  ALL content written to the manual MUST be in Finnish.
---

# Owner Manual Sync (`update-docs`)

The owner docs are read on both phone and Mac. Files (2026-11-10 split):

| File | Content |
|---|---|
| `docs/manual.md` | short quick reference ("pikaopas"): architecture, components, command tables, workflows |
| `docs/reference.md` | details: component settings, data model, filtering, limits, domain and certificates, security, data/logs/schedules, public page, repo and deploy, full command list, file list |
| `docs/troubleshooting.md` | check warnings, `why`, debug mode, when a part fails |
| `docs/incident.md` | suspected break-in steps |
| `docs/recovery.md` | backups, restore, moving to a new machine |
| `docs/technologies.md` | background technologies with examples |
 Source of truth order: KI Specs (docs/ki/) > Source Code > manual. The manual follows the KIs; never the other way round.

## Rules

- Language: Finnish only. KIs are in English; translate, do not copy English text into the manual. Commands, paths, config keys and proper names stay as written (DoH, DoT, Pi-hole).
- Secrets: never write real DoH paths, DoT names, download paths, tokens, keys or personal data. Example values must be invented (e.g. `a3f9c1_liisa`).
- Style: concise but clear, with worked examples that show how things behave in practice. Commands and paths in backticks; multi-line commands in fenced code blocks so they can be copied whole on a phone.
- Structure: keep the existing files, section order and headings. Details go to `reference.md`; `manual.md` stays short and is updated only when a command, workflow or component summary changes. Add a section only for something new (e.g. a new domain like `api/` or `clients/admin/`); place it next to the related section.
- Edits: minimal and section-scoped. Change only what the code or KIs changed; do not reword sections that are still correct.
<<<<<<< HEAD
- One file: everything stays in `docs/manual/manual.md`.
=======
- Every file starts with the file list line; keep it in sync if a file is added.
>>>>>>> refs/remotes/origin/main

## Procedure

1. Find what changed:
   - `git log --stat` and `git diff` since the last commit that touched the owner docs (`git log -1 --format=%H -- docs/manual.md docs/reference.md docs/troubleshooting.md docs/incident.md docs/recovery.md docs/technologies.md`).
   - Read the affected KI modules in `docs/ki/` and the changed source files.
2. Map each change to the files and sections it affects (e.g. a new command → `reference.md` `## Komennot` and the `manual.md` command tables; new file → `reference.md` `## Tiedostot`; changed limit → `reference.md` `## Rajat` and `manual.md` section 2.2; new check warning → `troubleshooting.md`).
3. For each affected section: read it, compare against the KI/code, and edit only the outdated lines. Every fact you write must come from a KI line or a source file you read this session; if you cannot confirm a fact, leave the old text and list it under Unverified.
4. Check:
   - No secrets (grep the diff for long hex strings and real-looking tokens).
   - Markdown tables: a `|` inside a cell is escaped as `\|`.
   - `git diff docs/` contains only the intended changes.
5. Report: changed sections (one line each), and Unverified items with how the owner can check them. Do not paste the manual.

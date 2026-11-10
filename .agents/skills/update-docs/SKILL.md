---
name: update-docs
description: >-
  Sync the Finnish owner manual docs/manual/manual.md with the current KIs (docs/ki/) and codebase.
  Use after behavior changes, when the owner asks to update the docs/manual, or after sync-kis.
  ALL content written to the manual MUST be in Finnish.
---

# Owner Manual Sync (`update-docs`)

`docs/manual/manual.md` is the owner's manual ("nxd.fi DNS – dokumentaatio"), read on both phone and Mac. Source of truth order: KI Specs (docs/ki/) > Source Code > manual. The manual follows the KIs; never the other way round.

## Rules

- Language: Finnish only. KIs are in English; translate, do not copy English text into the manual. Commands, paths, config keys and proper names stay as written (DoH, DoT, Pi-hole).
- Secrets: never write real DoH paths, DoT names, download paths, tokens, keys or personal data. Example values must be invented (e.g. `a3f9c1_liisa`).
- Style: concise but clear, with worked examples that show how things behave in practice. Commands and paths in backticks; multi-line commands in fenced code blocks so they can be copied whole on a phone.
- Structure: keep the existing section order and headings. Add a section only for something new (e.g. a new domain like `api/` or `clients/admin/`); place it next to the related section.
- Edits: minimal and section-scoped. Change only what the code or KIs changed; do not reword sections that are still correct.
- One file: everything stays in `docs/manual/manual.md`.

## Procedure

1. Find what changed:
   - `git log --stat` and `git diff` since the last commit that touched `docs/manual.md` (`git log -1 --format=%H -- docs/manual.md`).
   - Read the affected KI modules in `docs/ki/` and the changed source files.
2. Map each change to the manual sections it affects (e.g. a new command → `## Komennot` table; new file → `## Tiedostot`; changed limit → `## Rajat`).
3. For each affected section: read it, compare against the KI/code, and edit only the outdated lines. Every fact you write must come from a KI line or a source file you read this session; if you cannot confirm a fact, leave the old text and list it under Unverified.
4. Check:
   - No secrets (grep the diff for long hex strings and real-looking tokens).
   - Markdown tables: a `|` inside a cell is escaped as `\|`.
   - `git diff docs/manual.md` contains only the intended changes.
5. Report: changed sections (one line each), and Unverified items with how the owner can check them. Do not paste the manual.

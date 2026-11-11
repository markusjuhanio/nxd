---
name: update-docs
description: >-
  Sync the Finnish owner docs (docs/manual/: 01-manual.md and its companion files) with the current KIs (docs/ki/) and codebase.
  Use after behavior changes, when the owner asks to update the docs/manual, or after sync-kis.
  ALL content written to the manual MUST be in Finnish.
---

# Owner Manual Sync (`update-docs`)

The owner docs are read on both phone and Mac. Files (2026-11-10 split):

| File | Content |
|---|---|
| `docs/manual/01-manual.md` | short quick reference ("pikaopas"): architecture, components, command tables, workflows |
| `docs/manual/02-reference.md` | details: component settings, data model, filtering, limits, domain and certificates, security, data/logs/schedules, public page, repo and deploy, full command list, file list |
| `docs/manual/03-troubleshooting.md` | check warnings, `why`, debug mode, when a part fails |
| `docs/manual/04-incident.md` | suspected break-in steps |
| `docs/manual/05-recovery.md` | backups, restore, moving to a new machine |
| `docs/manual/06-technologies.md` | background technologies with examples |
 Source of truth order: KI Specs (docs/ki/) > Source Code > manual. The manual follows the KIs; never the other way round.

## Rules

- Language: Finnish only. KIs are in English; translate, do not copy English text into the manual. Commands, paths, config keys and proper names stay as written (DoH, DoT, Pi-hole).
- Secrets: never write real DoH paths, DoT names, download paths, tokens, keys or personal data. Example values must be invented (e.g. `a3f9c1_liisa`).
- Style: concise but clear, with worked examples that show how things behave in practice. Commands and paths in backticks; multi-line commands in fenced code blocks so they can be copied whole on a phone.
- Structure: keep the existing files, section order and headings. Details go to `02-reference.md`; `01-manual.md` stays short and is updated only when a command, workflow or component summary changes. Add a section only for something new (e.g. a new domain like `api/` or `clients/admin/`); place it next to the related section.
- Edits: minimal and section-scoped. Change only what the code or KIs changed; do not reword sections that are still correct.
- Every file starts with the file list line; keep it in sync if a file is added.
- No duplicates: before writing, grep all six files for the topic's key terms (command names, group prefixes, config keys). If the topic already has a section, extend or fix that section; never add a parallel list or section that repeats it. New text goes at the end of the related section, never between paragraphs that belong together.
- Order and behavior of external software (Pi-hole, dnsdist, unbound, Caddy): state a sequence or rule only if it is in the source, a KI, or the existing manual. Do not reconstruct it from memory (e.g. Pi-hole's CNAME check runs on the upstream answer, not before unbound).
- Terms: use the names of the installed versions (Pi-hole v6: allow/deny list, not whitelist/blacklist).

## Procedure

1. Find what changed:
   - `git log --stat` and `git diff` since the last commit that touched the owner docs (`git log -1 --format=%H -- docs/manual/01-manual.md docs/manual/02-reference.md docs/manual/03-troubleshooting.md docs/manual/04-incident.md docs/manual/05-recovery.md docs/manual/06-technologies.md`).
   - Read the affected KI modules in `docs/ki/` and the changed source files.
2. Map each change to the files and sections it affects (e.g. a new command → `02-reference.md` `## Komennot` and the `01-manual.md` command tables; new file → `02-reference.md` `## Tiedostot`; changed limit → `02-reference.md` `## Rajat` and `01-manual.md` section 2.2; new check warning → `03-troubleshooting.md`).
3. For each affected section: read it, compare against the KI/code, and edit only the outdated lines. Every fact you write must come from a KI line or a source file you read this session; if you cannot confirm a fact, leave the old text and list it under Unverified.
4. Check:
   - No secrets (grep the diff for long hex strings and real-looking tokens).
   - Markdown tables: a `|` inside a cell is escaped as `\|`.
   - `git diff docs/manual/` contains only the intended changes.
   - Re-read every changed paragraph in full: Finnish grammar and typos (e.g. "jos jokin … epäonnistuu", not "mikään"), labels that match their content, and no sentence elsewhere in the same section that now contradicts the new text.
5. Report: changed sections (one line each), and Unverified items with how the owner can check them. Do not paste the manual.

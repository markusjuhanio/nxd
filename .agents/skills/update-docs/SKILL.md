---
name: update-docs
description: >-
  Sync current KIs/codebase to Google Docs "nxd.fi DNS – dokumentaatio".
  ALL content written to the document MUST be in Finnish.
---

# Google Docs Sync (`update-docs`)

Synchronizes Knowledge Items (docs/ki/) and codebase documentation to the Google Doc "nxd.fi DNS – dokumentaatio". **All content written to the document MUST be in Finnish — no exceptions.**

Uses the `gdocs` CLI (from the gdocs plugin). Authentication is handled by the plugin — run the setup step from the gdocs skill's SKILL.md if `gdocs` is not yet on PATH.

## Document ID

The document ID is the segment between `/d/` and `/edit` in the Google Doc URL. Ask the user for the URL if the ID is not known; do not attempt to search for it.

Known document: **nxd.fi DNS – dokumentaatio**
- URL: https://docs.google.com/document/d/1qa5KFvquLov5Aj55Xr6TbnKMgc_yiUPLbaMvh7hYCXQ/edit
- ID: `1qa5KFvquLov5Aj55Xr6TbnKMgc_yiUPLbaMvh7hYCXQ`

## Execution Workflow

### 1. Verify gdocs Access

```bash
gdocs auth status
```

If not authenticated, follow the authentication flow in the gdocs skill's SKILL.md.

### 2. Confirm Document ID

Extract the document ID from the user-provided URL (segment between `/d/` and `/edit`).
Verify access:

```bash
gdocs readonly read DOC_ID --json
```

If this fails with 403, inform the user and stop.

### 3. Read Current KIs

1. Read all KI files from `docs/ki/`:
   - Use `find_file_by_name` to locate all `.md` files in `docs/ki/`
   - Read each KI file to understand current documentation state
2. Read the master index: `docs/ki/README.md`
3. Read the work log: `docs/work-log.md` for recent changes

### 4. Read Codebase Context

1. Inspect relevant source files referenced in KIs
2. Run `git status` and `git log --stat` to identify recent changes
3. Build a comprehensive view of the current system state

### 5. Sync to Google Docs

1. Use `gdocs` CLI to update the document:
   - Read current content: `gdocs readonly read DOC_ID`
   - Compare with KIs/codebase state
   - Generate Finnish-language updates that reflect current KIs and codebase
   - Apply updates with `gdocs mutate sed` (surgical edits) or `gdocs mutate sync` (full section sync)

2. Content structure for Google Doc:
   - Maintain existing document structure
   - Update sections based on KI modules:
     - Architecture and flow
     - Data models
     - Security and networking
     - Operations and deployment
     - Monitoring and CLI
   - All content MUST be written in Finnish — translate KI source material from English to Finnish
   - Do not write any English text into the document

### 6. Verification

1. Confirm the document was updated successfully
2. Report what sections were modified and provide the doc URL
3. Note any discrepancies or manual review needed

## Error Handling

- If `gdocs auth status` fails: run `gdocs auth login` and follow the browser flow
- If 403 on read/write: check that the Google account has access to the document
- If content exceeds limits: split into multiple updates or summarize

## Notes

- **Language**: ALL content written to the document MUST be in Finnish. KI files are in English — translate everything before writing to the doc. Never write English text into the document.

---
name: update-docs
description: >-
  Sync current KIs/codebase to Google Docs "nxd.fi DNS – dokumentaatio".
  Updates are written in English regardless of the document's language.
---

# Google Docs Sync (`update-docs`)

Synchronizes Knowledge Items (docs/ki/) and codebase documentation to the Google Doc "nxd.fi DNS – dokumentaatio". All updates are written in English.

## Prerequisites

The MCP Google Workspace server must be active and configured. This requires:
- MCP server `google-workspace` to be loaded
- Valid Google Application Credentials at `~/.config/gcloud/application_default_credentials.json`
- Access to the Google Doc "nxd.fi DNS – dokumentaatio"

## Execution Workflow

### 1. Verify MCP Connection

1. Check if MCP Google Workspace server is available:
   ```bash
   # List available MCP servers
   # Should show "google-workspace" in the list
   ```
2. If not available, inform the user that the MCP server needs to be restarted or configured.

### 2. Locate Google Doc

1. Use MCP Google Workspace tools to find the document:
   - Search for document by title: "nxd.fi DNS – dokumentaatio"
   - Retrieve the document ID
2. If document not found, inform the user and request verification of the document name and access permissions.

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

1. Use MCP Google Workspace tools to update the document:
   - Read the current document content
   - Compare with KIs/codebase state
   - Generate English updates that reflect current KIs and codebase
   - Update the document with new/changed content

2. Content structure for Google Doc:
   - Maintain existing document structure
   - Update sections based on KI modules:
     - Architecture and flow
     - Data models
     - Security and networking
     - Operations and deployment
     - Monitoring and CLI
   - All new content in English
   - Preserve any existing Finnish content unless it needs updating

### 6. Verification

1. Confirm the document was updated successfully
2. Report what sections were modified
3. Note any discrepancies or manual review needed

## Error Handling

- If MCP server is not available: Stop and inform user to check MCP configuration
- If document not found: Verify document name and access permissions
- If write fails: Check Google API permissions and credentials
- If content exceeds limits: Split into multiple updates or summarize

## Notes

- This skill operates in English mode for all updates
- The original document is in Finnish, but new/updated content should be in English
- Consider maintaining a bilingual approach if needed for existing Finnish sections

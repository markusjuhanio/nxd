---
name: fix-changes
description: >-
  Fix issues identified by the verify-changes skill. Takes the verification findings
  from verification-findings.md and applies the suggested fixes to the codebase.
---

# Fix Code Changes

## Procedure

1. **Read Verification Findings**:
   - Read `verification-findings.md` from the project root
   - If the file doesn't exist, ask the user to run verify-changes first
   - Parse the issues and their suggested fixes

2. **Plan Fixes**:
   - Review all issues and group them by file
   - Identify dependencies between fixes (some fixes may depend on others)
   - Determine the order of fixes (typically: critical → high → medium → low → style)
   - Check if any fixes require user confirmation (e.g., breaking changes)

3. **Apply Fixes**:
   - For each issue in order of severity:
     - Read the target file if not already loaded
     - Apply the suggested fix using the edit tool
     - If the suggested fix is a description rather than code, implement it appropriately
     - Ensure the fix follows the existing codebase patterns
   - For style violations:
     - Apply the suggested style changes
     - Ensure consistency with the broader codebase

4. **Verify Fixes**:
   - After applying fixes, verify they don't introduce new issues
   - Check that the fixes actually address the reported problems
   - Ensure no syntax errors were introduced
   - Run any available linting or type checking if present

5. **Update Findings File**:
   - Mark fixed issues in `verification-findings.md`
   - Add a section at the top: `## Fix Status`
   - List which issues were fixed and which remain
   - Example:
     ```markdown
     ## Fix Status
     - Critical Issues: 2/2 fixed
     - High Severity: 3/3 fixed
     - Medium Severity: 1/2 fixed (remaining: <issue name>)
     - Low Severity: 0/1 fixed (remaining: <issue name>)
     - Style Violations: 4/4 fixed
     ```

6. **Output Summary**:
   - Report the number of fixes applied
   - List any issues that couldn't be fixed (with reasons)
   - Note any manual steps required
   - Suggest next steps (e.g., run tests, commit changes)

## Fix Guidelines

- **Preserve Intent**: Ensure fixes don't change the intended functionality of the code
- **Minimal Changes**: Make the smallest change necessary to fix the issue
- **Context Awareness**: Consider surrounding code and overall architecture
- **Backward Compatibility**: Avoid breaking changes unless necessary for security
- **Test Coverage**: If tests exist, verify they still pass after fixes
- **Documentation**: Update comments/docs if the fix changes behavior

## When to Ask for Confirmation

Before applying fixes that:
- Change public APIs or interfaces
- Remove or significantly alter existing functionality
- Require dependency updates
- Could have performance implications
- Are ambiguous or multiple solutions exist

## Notes

- Always read the original file before editing to understand full context
- Use edit tool for modifications; prefer it over write for existing files
- If a suggested fix is unclear, implement the best solution based on context
- After fixing, consider running verify-changes again to ensure no new issues
- Keep the verification-findings.md file as a record of the review process

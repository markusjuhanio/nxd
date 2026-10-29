## [2026-10-29 11:43] [nxd] [main] Add sync-kis skill

**Objective & Rationale**: Provide automated slash command `/sync-kis` to audit codebase changes and synchronize Knowledge Items (`docs/ki/`) with architecture rules, invariants, and token-optimized formatting standards. (<50w)

**Implementation Plan Summary**:
- Created `.agents/skills/sync-kis/SKILL.md` defining discovery, YAML frontmatter standards, token-efficient table/pipeline structures, and domain lifecycle.

**Walkthrough Summary**:
- Added `.agents/skills/sync-kis/SKILL.md` registering the `/sync-kis` command.
- Verified file format matches repository standards.

**Current Status / TODOs**:
- [x] Add sync-kis skill
- [ ] Add future domains (`api`, `frontend`) when implemented

**Blockers**: None

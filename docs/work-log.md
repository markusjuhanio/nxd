## [2026-10-29 11:47] [nxd] [main] Make document links workspace-relative

**Objective & Rationale**: Replace machine-dependent `/Users/markusollonqvist/` absolute links with workspace-relative paths across documentation and skills for portability across hosts and environments. (<50w)

**Implementation Plan Summary**:
- Converted all links in `docs/ki/`, `docs/ki/dns/`, and `.agents/skills/sync-kis/` to workspace-relative Markdown links.
- Verified zero occurrences of absolute user home directory remain in `docs/` and `.agents/`.

**Walkthrough Summary**:
- Updated `docs/ki/README.md`, `docs/ki/dns/README.md`, `01-architecture-and-flow.md`, `02-profiles-and-filtering.md`, `03-security-and-networking.md`, `04-operations-and-deploy.md`, and `.agents/skills/sync-kis/SKILL.md`.

**Current Status / TODOs**:
- [x] Convert document links to workspace-relative paths
- [x] Add sync-kis skill
- [ ] Add future domains (`api`, `frontend`) when implemented

**Blockers**: None

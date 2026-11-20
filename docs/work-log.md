## [2026-11-20 08:03] [nxd] [main] roadmap 2(c) owner docs — sqlite store data model + recovery

**Objective & Rationale**: Roadmap 2(c) — finish the Finnish owner docs for the SQLite data source: the store's role in the data model and the backup/restore coverage of `state/data.sqlite`.

**Implementation Plan Summary**:
- Direct task (docs-only); gaps found by reading the manual against `core/store/`, `core/system/{backup-infra,restore-test}.ts`, `commands/system/data-import.ts` and `server/dnsdist/dnsdist.conf`.
- `05-recovery.md`: `state/data.sqlite` added to backup contents and restore-test text; new move step installs it to `/var/lib/nxd/data.sqlite` (dir 700, file 600, root); absent-snapshot path → `data-import apply` after deploy, accounts recreated by hand.
- `02-reference.md`: Tietomalli gains the store-authority paragraph (transaction → `data.log` → regenerated `.lua`); table cells name the tables; `debug.lua` joins the dnsdist re-read list, the file table and the not-in-repo list.
- `01-manual.md`/`03-troubleshooting.md`: `debug.lua` joins the polled files; permission advice names the three generated files (`safesearch.lua` stays root:root 644).

**Walkthrough Summary**:
- Reviewer round 1: 3 low findings — account row missing the `limits`-table note, `data/debug.lua` missing from the file table, stale permission line in `03`.
- Round 2 caught the round-1 fix's too-broad `data/*.lua` glob (`safesearch.lua` is root:root 644 — a bare `chmod 640` locks out `_dnsdist`); named set applied in both docs.
- Round 3: no findings.

**Evidence**:
- Verified: reviewer rounds 1–3 (`.agents/reports/review-2c-owner-docs{,-r2,-r3}.md`); round 3 clean.
- Verified: commit `4c4a25c` pushed — `git status -sb` clean and not ahead of origin.

**Execution Rules**: owner docs are Finnish; `safesearch.lua` is root:root 644 — never chmod it with the generated set.

**Current Status / TODOs**:
- [x] Owner docs updated, reviewed, committed and pushed (`4c4a25c`)

**Blockers**: None

**Files Modified**: `docs/manual/{01-manual,02-reference,03-troubleshooting,05-recovery}.md`
**Plan**: None
**Git Context**: `4c4a25c document sqlite store and restore in owner docs` on `main`, pushed

**Verification Status**: Reviewed (docs) - no open findings
**Pushed**: Yes (4c4a25c)
**Deployed**: Not needed (docs only)
**Status**: Done

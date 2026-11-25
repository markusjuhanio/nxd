## [2026-11-25 13:48] [nxd] [main] Fix threat log writing every blocked query

**Objective & Rationale**: `/var/lib/nxd-threats` logged every blocked name with user+profile+domain — only threat-category blocks may be logged with identity (privacy model). Owner reported telemetry domains in the file.

**Walkthrough Summary**:
- Ruled out list data (`why` + `grep` on `/var/lib/nxd/lists` show ads-only for the logged names), stale stores (restart at 13:25, marker = MANIFEST), and the deployed conf (`diff` vs repo identical, process runs `/etc/dnsdist/dnsdist.conf`, no `-C`).
- Contradiction pinned down: one query logged `blocked (ads)` in the debug log AND a threat line at the same second — impossible under the code unless the flag check is dead.
- Cause: dnsdist `dq:getTag` returns `""` for an unset tag, never nil — so `dq:getTag("nxdt") ~= nil` was always true and every block threat-logged. Verified in dnsdist 2.1.x source (`getTag` binding returns `string()`).
- Fixed same bug class twice more in rule 8: `nxddoh` (DoH counter counted every query) and `dec == nil` safety net (dead, now `== ""`).

**Evidence**:
- Verified: `dq:getTag` returns `string()` for unset tags — dnsdist `rel/dnsdist-2.1.x` source `dnsdist-lua-bindings-dnsquestion.cc`.
- Verified on `mini` (owner run): `blocked (ads)` + same-second threat line for `o4507463137361920.ingest.us.sentry.io` at 13:33:11; deployed conf `diff` clean vs repo.
- Verified on `mini` (owner run): `deploy` → `deployed e766bfb`; dnsdist restarted 13:49:47; `check` all rows OK; `DoH · 0 req · last never` (counter no longer counts every query); dig `o4507463137361920.ingest.us.sentry.io` at 13:50:30 → `blocked (ads)` in debug log, **no** threat line; last threat lines 13:49:43 from the old process.

**Current Status / TODOs**:
- [x] Root cause found and verified in dnsdist source
- [x] Fix in `server/dnsdist/dnsdist.conf` (3 tag checks)
- [x] Change review (#1: no findings)
- [x] Commit + push; owner deploy + dnsdist restart + live verify

**Blockers**: None
**Files Modified**: `server/dnsdist/dnsdist.conf`, `docs/work-log.md`
**Plan**: None
**Git Context**: `e766bfb` fix getTag empty-string checks that threat-logged every block

**Verification Status**: Verified - No Issues
**Pushed**: Yes (`e766bfb`)
**Deployed**: Yes (`e766bfb` — owner output `deployed e766bfb`; `check` all rows OK; dig shows `blocked (ads)` with no threat line)
**Status**: Done

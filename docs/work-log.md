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
- Unverified: fix not yet deployed — needs `deploy` + `systemctl restart dnsdist`, then `debug-user` + a dig to confirm no new threat line.

**Current Status / TODOs**:
- [x] Root cause found and verified in dnsdist source
- [x] Fix in `server/dnsdist/dnsdist.conf` (3 tag checks)
- [x] Change review (#1: no findings)
- [ ] Commit + push; owner deploy + dnsdist restart + live verify

**Blockers**: None
**Files Modified**: `server/dnsdist/dnsdist.conf`, `docs/work-log.md`
**Plan**: None
**Git Context**: None yet

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-11-25 12:20] [nxd] [main] Rename rotate-dot-name → rotate-sni

**Objective & Rationale**: Rename the `rotate-dot-name` command to `rotate-sni` — the SNI has been the credential for both DoH and DoT since roadmap 4f, so the DoT-only name is stale.

**Plan**: `.agents/plans/2026-11-25-rename-rotate-sni.md` — approved by owner 2026-11-25 (complexity 2/10, plan review skipped per Complexity, same-session implementation).

**Walkthrough Summary**:
- `git mv` command + test file to `rotate-sni`; `rotateDotName` → `rotateSni`, audit tag, `USAGE`, `commands` list, `server/links`, printed line → `SNI rotated for …`; KI + Finnish owner docs renamed (delegated worker).

**Evidence**:
- Verified: `npm run check` — tsc/eslint/prettier clean, 659/659 tests (this session).
- Verified: `grep -rn 'rotate-dot-name\|rotateDotName'` hits only history docs + this entry (this session).
- Verified on `mini` (owner run): `sudo deploy` → `deployed b144f5b` (old file/link removed, `rotate-sni` link created); `file-check accept` → `baseline saved: 313 entries`; `check` all rows OK; `commands` shows `rotate-sni` + `rotate-download-path`, no `rotate-dot-name`; `rotate-sni` bare → `usage: rotate-sni <user> <profile>`.

**Current Status / TODOs**:
- [x] Plan approved, work-log line written
- [x] Implement rename + tests + docs
- [x] `npm run check` green
- [x] Change review (#1: no findings)
- [x] Commit + push; owner server steps (`commands`, links, `rotate-sni` usage)

**Blockers**: None
**Files Modified**: `commands/users/rotate-sni.ts` (renamed), `core/profiles/lifecycle.ts`, `core/system/command-list.ts`, `server/links`, `tests/commands/users/rotate-sni.test.ts` (renamed), `tests/core/{profiles/lifecycle,system/command-list}.test.ts`, `docs/ki/{conventions,core/01-shared-core,server/{02-profiles-and-filtering,05-monitoring-and-cli}}.md`, `docs/manual/{01,02,04,06}`, `docs/work-log.md`
**Git Context**: `b144f5b` rename rotate-dot-name to rotate-sni

**Verification Status**: Verified - No Issues
**Pushed**: Yes (`b144f5b`)
**Deployed**: Yes (`b144f5b` — owner output `deployed b144f5b`; `check` all OK; `commands` shows `rotate-sni`; `rotate-sni` prints its usage line)
**Status**: Done

## [2026-11-25] [nxd] [main] KI + owner-docs sync

**Objective & Rationale**: `sync-kis` + `update-docs` pass against audited `8ee807a`. Three read-only scouts audited server-domain KIs vs `server/`+`commands/`, core-domain KIs vs `core/`, and the Finnish owner docs vs KIs and code; every lead was verified at its cited lines before editing.

**Walkthrough Summary**:
- KI fixes: admin socket parent dir mode (0700 is `RuntimeDirectory`, not the socket); SafeSearch target lists corrected to `dnsdist.conf`; unbound has no control interface + `_dnsdist` egress exception `86.54.11.1:53`; `rate-limit ip 0` → 1,000,000-qps rule; `getUsage` cap lives in the command wrapper (1–3660); store row-swap helpers described as test seeding; `publishBundle` verify wording; USB mirror is `rsync -a --delete` (the "+7 on backup" claim never existed); `live` is aggregate counts, no per-query stream; del-profile explains `deleteUserRowIfProfileless`; new `rate-limit <target>`/`add-user <id> [qps]` forms; Action Guard for own-allow > own-deny > categories + SafeSearch never bypassed by an allow.
- Owner-docs (Finnish) fixes: `del-user <id>` and per-user `set-stats` usage; own-domain command table added to 01; `rate-limit <target>` read form + `live` min 5 s; IP-brute-force claim aligned to the 50-qps default; dnsdist reload ~1 s; `check-ports` = dropped connections; warn table additions (`dot-cert` missing copy, `backup` status file, `lists` unreadable store, `files` crash-mid-run); file-table omissions filled (`lists/`, `public/fonts/`, unbound confs, `10-no-password.conf`, tmpfiles dirs, `/var/lib/nxd-threats/`); Jobs `bundle` state; backup content list completed; `_dnsdist` egress exception in 06.

**Evidence**:
- Verified: every KI/doc lead re-read at its cited file:line before editing (scout reports are leads, not verdicts); "never implemented" claims checked with `git log -p` history.
- Verified on `mini` (owner run): `rate-limit` → `ip 200 qps`, so 02's line now names the deployed 200; `files.base` lists `/opt/nxd/dns/data/profiles/*.uuid` — watched on purpose (they are profile state, not bundle-generated data — the KI "no generated data file" line stands).
- Unverified: host-side facts not in repo (fstab, `/etc/ufw/user.rules`, `/etc/ovh-dynhost.env` mode).

**Possible bugs reported to owner** (not "fixed" in docs): `getUsage` lacks the 3660 cap for non-CLI callers; `checkProfileBind` interpolates user/profile into `new RegExp` unescaped; `publishBundle` joins `BundleFile.name` without the `[\w.-]+` validation; stale self-referencing line numbers in `restore.ts` comments.

**Current Status / TODOs**:
- [x] Audit server + core KIs and owner docs vs code
- [x] Verify leads, apply KI edits
- [x] Apply Finnish owner-docs edits
- [x] Docs review (#1: 2 low fixed; #2 clean)
- [x] Owner commit (`bd2c4d8`, `0322066`, `9dd4948` — pushed)

**Blockers**: None
**Files Modified**: `docs/ki/*` (7 modules + `conventions.md`), `docs/manual/01,02,03,05,06`, `docs/work-log.md`
**Git Context**: audited `8ee807a`; `bd2c4d8` point owner docs at the finnish-style skill; `0322066` sync kis and owner docs to the code state; `9dd4948` fix the ip limit figure to the deployed 200

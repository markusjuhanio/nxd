## [2026-12-11 21:07] [nxd] [main] core boring domain refactor D11 — system services and live modules

**Objective & Rationale**: owner request — complete the 11-task domain-folder boring-code refactor of `core/` with `core/system/` part 2.

**Implementation Plan Summary**:
- Plan: [core-boring-domain-11-system-services.md](file:///Users/markus/nxd/.agents/plans/core-boring-domain-11-system-services.md) — Complexity 2/10, owner pre-approved; `check-plan.sh` prints `plan ok`.
- Clean `core/system/{caddy,command-list,events,status-page,status-stats,wireguard}.ts` with zero behavior change.

**Walkthrough Summary**:
- Removed redundant file headers across all six files, normalized `/* ... */` inline comments to `// ...` in `status-page.ts` and `status-stats.ts`, and replaced return ternaries in `events.ts`, `status-page.ts`, and `wireguard.ts` with explicit guard clauses.
- Completes the D1–D11 domain-folder boring-code refactor series across all 83 `core/**/*.ts` files.

**Evidence**:
- Verified: `check-plan.sh` prints `plan ok`, `node --check` clean, `tsc --noEmit`, `eslint .`, `prettier --check core/system/`, and `npm test` (801/801 passing).
- Verified: independent change review (`full-review` profile) — round 1 no findings (`.agents/reports/verification-findings.md`).

**Execution Rules**: zero external behavior change; match `api/routes/` flat boring-code style and `api/server/ctl.ts` comment style; owner pre-approved.

**Current Status / TODOs**:
- [x] plan approval, implement D11, verification suite green, independent change review, commit + push

**Blockers**: None

**Files Modified**: core/system/{caddy,command-list,events,status-page,status-stats,wireguard}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-domain-11-system-services.md
**Git Context**: base `f0e424d`
**Cycle**: Started 2026-12-11 21:04; Finished 2026-12-11 21:07; Plan rounds -; Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: With this commit
**Deployed**: Not needed (owner can run `deploy` on `mini` whenever convenient)
**Status**: Done

## [2026-12-11 21:03] [nxd] [main] core boring domain refactor D10 — system ops and data modules

**Objective & Rationale**: owner request — continue the 11-task domain-folder boring-code refactor of `core/` with `core/system/` part 1.

**Implementation Plan Summary**:
- Plan: [core-boring-domain-10-system-ops.md](file:///Users/markus/nxd/.agents/plans/core-boring-domain-10-system-ops.md) — Complexity 2/10, owner pre-approved; `check-plan.sh` prints `plan ok`.
- Clean `core/system/{backups,restore,jobs,updates,dyndns,safesearch}.ts` with zero behavior change.

**Walkthrough Summary**:
- Removed redundant file headers, normalized `/* ... */` inline comments to `// ...` in `restore.ts` and `dyndns.ts`, and replaced return ternaries in `backups.ts`, `jobs.ts`, `updates.ts`, and `dyndns.ts` with explicit guard clauses.
- Fixed 1 low finding from `full-review` (restored the Mac-side `PATH` exception why comment in `restore.ts`).

**Evidence**:
- Verified: `check-plan.sh` prints `plan ok`, `node --check` clean, `tsc --noEmit`, `eslint .`, `prettier --check core/system/`, and `npm test` (801/801 passing).
- Verified: independent change review (`full-review` profile) — 1 low finding fixed (`.agents/reports/verification-findings.md`).

**Execution Rules**: zero external behavior change; match `api/routes/` flat boring-code style and `api/server/ctl.ts` comment style; owner pre-approved.

**Current Status / TODOs**:
- [x] plan approval, implement D10, verification suite green, independent change review, commit + push

**Blockers**: None

**Files Modified**: core/system/{backups,restore,jobs,updates,dyndns,safesearch}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-domain-10-system-ops.md
**Git Context**: base `0745ded`
**Cycle**: Started 2026-12-11 20:58; Finished 2026-12-11 21:03; Plan rounds -; Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: With this commit
**Deployed**: Not needed (can wait until series completes)
**Status**: Done

## [2026-12-11 20:57] [nxd] [main] core boring domain refactor D9 — checks modules

**Objective & Rationale**: owner request — continue the 11-task domain-folder boring-code refactor of `core/` with `core/checks/`.

**Implementation Plan Summary**:
- Plan: [core-boring-domain-09-checks.md](file:///Users/markus/nxd/.agents/plans/core-boring-domain-09-checks.md) — Complexity 2/10, owner pre-approved; `check-plan.sh` prints `plan ok`.
- Clean all twelve `core/checks/` files with zero behavior change.

**Walkthrough Summary**:
- Removed redundant file headers across all twelve `core/checks/` files, replaced return ternaries in `domain.ts` and `machine.ts` with explicit guard clauses, and converted `formatCategoryList` to block-body arrow.

**Evidence**:
- Verified: `check-plan.sh` prints `plan ok`, `node --check` clean, `tsc --noEmit`, `eslint .`, `prettier --check core/checks/`, and `npm test` (801/801 passing).
- Verified: independent change review (`full-review` profile) — round 1 no findings (`.agents/reports/verification-findings.md`).

**Execution Rules**: zero external behavior change; match `api/routes/` flat boring-code style and `api/server/ctl.ts` comment style; owner pre-approved.

**Current Status / TODOs**:
- [x] plan approval, implement D9, verification suite green, independent change review, commit + push

**Blockers**: None

**Files Modified**: core/checks/{check,details,domain,files,iptag,lists,machine,ports,probes,profile,since,status}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-domain-09-checks.md
**Git Context**: base `e5fd849`
**Cycle**: Started 2026-12-11 20:54; Finished 2026-12-11 20:57; Plan rounds -; Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: With this commit
**Deployed**: Not needed (can wait until series completes)
**Status**: Done

## [2026-12-11 20:53] [nxd] [main] core boring domain refactor D8 — dnsdist modules

**Objective & Rationale**: owner request — continue the 11-task domain-folder boring-code refactor of `core/` with `core/dnsdist/`.

**Implementation Plan Summary**:
- Plan: [core-boring-domain-08-dnsdist.md](file:///Users/markus/nxd/.agents/plans/core-boring-domain-08-dnsdist.md) — Complexity 2/10, owner pre-approved; `check-plan.sh` prints `plan ok`.
- Clean all ten `core/dnsdist/` files with zero behavior change.

**Walkthrough Summary**:
- Removed redundant file headers across `core/dnsdist/`, replaced return ternaries in `certs.ts` and `limits.ts` with explicit guard clauses, and converted `sumForKey` in `usage.ts` to block-body arrow.
- Fixed 1 low finding from `full-review` (duplicated phrase in `doh.ts:1` header comment).

**Evidence**:
- Verified: `check-plan.sh` prints `plan ok`, `node --check` clean, `tsc --noEmit`, `eslint .`, `prettier --check core/dnsdist/`, and `npm test` (801/801 passing).
- Verified: independent change review (`full-review` profile) — 1 low finding fixed (`.agents/reports/verification-findings.md`).

**Execution Rules**: zero external behavior change; match `api/routes/` flat boring-code style and `api/server/ctl.ts` comment style; owner pre-approved.

**Current Status / TODOs**:
- [x] plan approval, implement D8, verification suite green, independent change review, commit + push

**Blockers**: None

**Files Modified**: core/dnsdist/{certs,debug,dnsdist,doh,dot,limits,ratelimit,safesearch,stats,usage}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-domain-08-dnsdist.md
**Git Context**: base `3b99090`
**Cycle**: Started 2026-12-11 20:49; Finished 2026-12-11 20:53; Plan rounds -; Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: With this commit
**Deployed**: Not needed (can wait until series completes)
**Status**: Done

## [2026-12-11 20:48] [nxd] [main] core boring domain refactor D7 — users and profiles modules

**Objective & Rationale**: owner request — continue the 11-task domain-folder boring-code refactor of `core/` with `core/users/` and `core/profiles/`.

**Implementation Plan Summary**:
- Plan: [core-boring-domain-07-users-profiles.md](file:///Users/markus/nxd/.agents/plans/core-boring-domain-07-users-profiles.md) — Complexity 2/10, owner pre-approved; `check-plan.sh` prints `plan ok`.
- Clean `core/users/{users,lifecycle,own-domains,users-cdb}.ts` and `core/profiles/{lifecycle,mobileconfig}.ts` with zero behavior change.

**Walkthrough Summary**:
- Removed redundant file headers, section banners, and obvious step comments while keeping `ctl.ts`-style business-rule, rollback, and security-guard comments.
- Normalized `/* ... */` inline comments to `// ...` and converted `capitalize` in `mobileconfig.ts` to block-body arrow.

**Evidence**:
- Verified: `check-plan.sh` prints `plan ok`, `node --check` clean, `tsc --noEmit`, `eslint .`, `prettier --check core/users/ core/profiles/`, and `npm test` (801/801 passing).
- Verified: independent change review (`full-review` profile) — round 1 no findings (`.agents/reports/verification-findings.md`).

**Execution Rules**: zero external behavior change; match `api/routes/` flat boring-code style and `api/server/ctl.ts` comment style; owner pre-approved.

**Current Status / TODOs**:
- [x] plan approval, implement D7, verification suite green, independent change review, commit + push

**Blockers**: None

**Files Modified**: core/users/{users,lifecycle,own-domains,users-cdb}.ts, core/profiles/{lifecycle,mobileconfig}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-domain-07-users-profiles.md
**Git Context**: base `9a2a30a`
**Cycle**: Started 2026-12-11 20:46; Finished 2026-12-11 20:48; Plan rounds -; Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: With this commit
**Deployed**: Not needed (can wait until series completes)
**Status**: Done

## [2026-12-11 20:45] [nxd] [main] core boring domain refactor D6 — accounts and partners modules

**Objective & Rationale**: owner request — continue the 11-task domain-folder boring-code refactor of `core/` with `core/accounts/` and `core/partners/`.

**Implementation Plan Summary**:
- Plan: [core-boring-domain-06-accounts-partners.md](file:///Users/markus/nxd/.agents/plans/core-boring-domain-06-accounts-partners.md) — Complexity 2/10, owner pre-approved; `check-plan.sh` prints `plan ok`.
- Clean `core/accounts/{accounts,lifecycle}.ts` and `core/partners/{partners,lifecycle}.ts` with zero behavior change.

**Walkthrough Summary**:
- Removed redundant file headers and section banner comments across all four files while keeping `ctl.ts`-style business-rule and transaction comments.

**Evidence**:
- Verified: `check-plan.sh` prints `plan ok`, `node --check` clean, `tsc --noEmit`, `eslint .`, `prettier --check core/accounts/ core/partners/`, and `npm test` (801/801 passing).
- Verified: independent change review (`full-review` profile) — round 1 no findings (`.agents/reports/verification-findings.md`).

**Execution Rules**: zero external behavior change; match `api/routes/` flat boring-code style and `api/server/ctl.ts` comment style; owner pre-approved.

**Current Status / TODOs**:
- [x] plan approval, implement D6, verification suite green, independent change review, commit + push

**Blockers**: None

**Files Modified**: core/accounts/{accounts,lifecycle}.ts, core/partners/{partners,lifecycle}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-domain-06-accounts-partners.md
**Git Context**: base `114cce0`
**Cycle**: Started 2026-12-11 20:43; Finished 2026-12-11 20:45; Plan rounds -; Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: With this commit
**Deployed**: Not needed (can wait until series completes)
**Status**: Done

## [2026-12-11 20:42] [nxd] [main] core boring domain refactor D5 — lists modules

**Objective & Rationale**: owner request — continue the 11-task domain-folder boring-code refactor of `core/` with `core/lists/`.

**Implementation Plan Summary**:
- Plan: [core-boring-domain-05-lists.md](file:///Users/markus/nxd/.agents/plans/core-boring-domain-05-lists.md) — Complexity 2/10, owner pre-approved; `check-plan.sh` prints `plan ok`.
- Clean `core/lists/` (`blocklist.ts`, `fetch.ts`, `sources.ts`) with zero behavior change; leave `provenance.ts` and `whitelist.ts` untouched.

**Walkthrough Summary**:
- Replaced return ternaries in `normalizeListName` and `parseListLine` with explicit guard clauses, converted `isDomainAncestor` and `getProfileCategories` to block-body arrows, and normalized `/* leave it; the next run retries. */` in `fetch.ts`.

**Evidence**:
- Verified: `check-plan.sh` prints `plan ok`, `node --check` clean, `tsc --noEmit`, `eslint .`, `prettier --check core/lists/`, and `npm test` (801/801 passing).
- Verified: independent change review (`full-review` profile) — round 1 no findings (`.agents/reports/verification-findings.md`).

**Execution Rules**: zero external behavior change; match `api/routes/` flat boring-code style and `api/server/ctl.ts` comment style; owner pre-approved.

**Current Status / TODOs**:
- [x] plan approval, implement D5, verification suite green, independent change review, commit + push

**Blockers**: None

**Files Modified**: core/lists/{blocklist,fetch,sources}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-domain-05-lists.md
**Git Context**: base `a48841e`
**Cycle**: Started 2026-12-11 20:40; Finished 2026-12-11 20:42; Plan rounds -; Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: With this commit
**Deployed**: Not needed (can wait until series completes)
**Status**: Done

## [2026-12-11 20:39] [nxd] [main] core boring domain refactor D4 — cdb modules

**Objective & Rationale**: owner request — continue the 11-task domain-folder boring-code refactor of `core/` with `core/cdb/`.

**Implementation Plan Summary**:
- Plan: [core-boring-domain-04-cdb.md](file:///Users/markus/nxd/.agents/plans/core-boring-domain-04-cdb.md) — Complexity 2/10, owner pre-approved; `check-plan.sh` prints `plan ok`.
- Clean `core/cdb/` (`bundle.ts`, `names.ts`, `read.ts`, `records.ts`, `write.ts`) with zero behavior change; leave `decide.ts` untouched.

**Walkthrough Summary**:
- Converted expression-body arrows to block-body arrows (`reverseDomainLabels`, `decodeCategoryMask`, `encodeBlocklistValue`, `computeFileSha256`, `readCurrentBundleVersion`), normalized `/* ... */` comments to `// ...`, and kept all binary format, wire-encoding, and bundle-publishing spec comments.

**Evidence**:
- Verified: `check-plan.sh` prints `plan ok`, `node --check` clean, `tsc --noEmit`, `eslint .`, `prettier --check core/cdb/`, and `npm test` (801/801 passing).
- Verified: independent change review (`full-review` profile) — round 1 no findings (`.agents/reports/verification-findings.md`).

**Execution Rules**: zero external behavior change; match `api/routes/` flat boring-code style and `api/server/ctl.ts` comment style; owner pre-approved.

**Current Status / TODOs**:
- [x] plan approval, implement D4, verification suite green, independent change review, commit + push

**Blockers**: None

**Files Modified**: core/cdb/{bundle,names,read,records,write}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-domain-04-cdb.md
**Git Context**: base `972f0ed`
**Cycle**: Started 2026-12-11 20:37; Finished 2026-12-11 20:39; Plan rounds -; Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: With this commit
**Deployed**: Not needed (can wait until series completes)
**Status**: Done

## [2026-12-11 20:36] [nxd] [main] core boring domain refactor D3 — store modules

**Objective & Rationale**: owner request — continue the 11-task domain-folder boring-code refactor of `core/` with `core/store/`.

**Implementation Plan Summary**:
- Plan: [core-boring-domain-03-store.md](file:///Users/markus/nxd/.agents/plans/core-boring-domain-03-store.md) — Complexity 3/10, owner pre-approved; `check-plan.sh` prints `plan ok`.
- Clean `core/store/` (`db.ts`, `rows.ts`, `publish.ts`, `tables/*.ts`) with zero behavior change; leave `guards.ts` and `schema.ts` untouched.

**Walkthrough Summary**:
- Stripped redundant file headers and narrative comments across `core/store/` while keeping `ctl.ts`-style why/spec comments (`0o711`/`0o600`, WAL pragma order, FK delete order, `stripNewlines` log-forging note).
- Replaced return ternaries in `getAccountRow`, `getPartnerRow`, `getUserRow`, and `getProfileRow` with explicit guard clauses, and normalized `/* already rolled back */` in `db.ts`.

**Evidence**:
- Verified: `check-plan.sh` prints `plan ok`, `node --check` clean, `tsc --noEmit`, `eslint .`, `prettier --check core/store/`, and `npm test` (801/801 passing).
- Verified: independent change review (`full-review` profile) — round 1 no findings (`.agents/reports/verification-findings.md`).

**Execution Rules**: zero external behavior change; match `api/routes/` flat boring-code style and `api/server/ctl.ts` comment style; owner pre-approved.

**Current Status / TODOs**:
- [x] plan approval, implement D3, verification suite green, independent change review, commit + push

**Blockers**: None

**Files Modified**: core/store/{db,publish,rows}.ts, core/store/tables/{accounts,debug,limits,lists,own-domains,partners,safesearch,users}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-domain-03-store.md
**Git Context**: base `61fe300`
**Cycle**: Started 2026-12-11 20:33; Finished 2026-12-11 20:36; Plan rounds -; Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: With this commit
**Deployed**: Not needed (can wait until series completes)
**Status**: Done

## [2026-12-11 20:27] [nxd] [main] core boring domain refactor D2 — runtime helpers

**Objective & Rationale**: owner request — continue the 11-task domain-folder boring-code refactor of `core/` with `core/runtime/`.

**Implementation Plan Summary**:
- Plan: [core-boring-domain-02-runtime.md](file:///Users/markus/nxd/.agents/plans/core-boring-domain-02-runtime.md) — Complexity 3/10, owner pre-approved; `check-plan.sh` prints `plan ok`.
- Clean seven `core/runtime/` files (`cli.ts`, `errors.ts`, `exec.ts`, `exec-pipe.ts`, `exec-stream.ts`, `fsx.ts`, `signals.ts`) with zero behavior change; leave `bin.ts`, `config.ts`, `context.ts`, `node.ts` untouched.

**Walkthrough Summary**:
- Cleaned seven `core/runtime/` files (`cli.ts`, `errors.ts`, `exec.ts`, `exec-pipe.ts`, `exec-stream.ts`, `fsx.ts`, `signals.ts`): stripped narrative comments, kept `ctl.ts`-style why/spec comments, replaced return ternaries with explicit guard clauses, combined duplicate `./exec.ts` imports, and flattened nested conditions.
- Left `bin.ts`, `config.ts`, `context.ts`, and `node.ts` untouched (already compliant).

**Evidence**:
- Verified: `node --check` clean on all seven modified `core/runtime/*.ts` files — command output this session.
- Verified: `tsc --noEmit`, `eslint .`, `prettier --check core/runtime/`, and `npm test` (801/801 passing) — command output this session.
- Verified: independent change review (`full-review` profile) — round 1 no findings (`.agents/reports/verification-findings.md`).

**Execution Rules**: zero external behavior change; match `api/routes/` flat boring-code style and `api/server/ctl.ts` comment style; owner pre-approved planning, execution, commit, and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement D2 (`core/runtime/`)
- [x] verification suite green
- [x] independent change review
- [x] commit + push

**Blockers**: None

**Files Modified**: core/runtime/{cli,errors,exec,exec-pipe,exec-stream,fsx,signals}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-domain-02-runtime.md
**Git Context**: base `2ee9f67`
**Cycle**: Started 2026-12-11 20:27; Finished 2026-12-11 20:32; Plan rounds -; Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: With this commit
**Deployed**: Not needed (can wait until series completes)
**Status**: Done

## [2026-12-11 20:20] [nxd] [main] core boring domain refactor D1 — pure helpers

**Objective & Rationale**: owner request — start an 11-task domain-folder boring-code refactor of `core/` matching `api/routes/` style and `api/server/ctl.ts` comment style, with zero behavior change.

**Implementation Plan Summary**:
- Plan: [core-boring-domain-01-pure.md](file:///Users/markus/nxd/.agents/plans/core-boring-domain-01-pure.md) — Complexity 2/10, owner pre-approved; `check-plan.sh` prints `plan ok`.
- Record the 11-task domain-folder split (D1–D11) in `docs/plans/roadmap.md`.
- Clean `core/pure/` (`doh.ts`, `format.ts`, `validate.ts`, `wireguard.ts`): remove dead `numberOrDash`/`stringOrDash`, unexport internal-only regexes and `isSameOrSubdomain`, strip narrative comments, and normalize block-body arrow shapes and explicit guard clauses.

**Walkthrough Summary**:
- Recorded the 11-task domain-folder refactor series (D1–D11) in `docs/plans/roadmap.md`.
- Cleaned `core/pure/{doh,format,validate,wireguard}.ts`: removed dead `numberOrDash`/`stringOrDash`, unexported internal-only regexes and `isSameOrSubdomain`, reused `DIGITS_PATTERN` in `parseInt64`, stripped narrative comments while keeping `ctl.ts`-style why/spec comments, and normalized block-body arrow shapes and explicit guard clauses.
- Updated `tests/core/pure/format.test.ts` and `docs/ki/core/01-shared-core.md`.

**Evidence**:
- Verified: `node --check` clean on all four `core/pure/*.ts` files — command output this session.
- Verified: `tsc --noEmit`, `eslint .`, `prettier --check core/pure/ tests/core/pure/`, and `npm test` (801/801 passing) — command output this session.
- Verified: independent change review (`full-review` profile) — round 1 no findings (`.agents/reports/verification-findings.md`).

**Execution Rules**: zero external behavior change; match `api/routes/` flat boring-code style and `api/server/ctl.ts` comment style; owner pre-approved planning, execution, commit, and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement D1 (`core/pure/`)
- [x] `npm run check` green
- [x] independent change review
- [x] commit + push

**Blockers**: None

**Files Modified**: core/pure/{doh,format,validate,wireguard}.ts, tests/core/pure/format.test.ts, docs/plans/roadmap.md, docs/ki/core/01-shared-core.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-domain-01-pure.md
**Git Context**: base `c90226d`
**Cycle**: Started 2026-12-11 20:20; Finished 2026-12-11 20:25; Plan rounds -; Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: With this commit
**Deployed**: Not needed (can wait until series completes)
**Status**: Done

## [2026-12-11 14:23] [nxd] [main] sync-kis audit — audited `dd89d63`

**Objective & Rationale**: owner ran `/sync-kis` — full audit of every Active domain's KIs (`core/`, `server/`) against committed code at `dd89d63`.

**Walkthrough Summary**:
- `docs/ki/core/01-shared-core.md`: added `core/partners/` and `core/pure/doh.ts` to `related_files`; added `cdb-fixture.ts` to entry points; fixed `runEntry` uid check (`process.getuid()`); added `partners/` and `lists` (`readListSourcesStatus`) to Layout; fixed `certs.ts` (`node:crypto` `X509Certificate.validTo`), `users.ts` (`getProfile` via `readProfileRow`), `db.ts` (removed duplicate sweep clause, noted `SQLITE_BUSY` skip), `rows.ts` (`partners` in `StoreRows`, `STORE_TABLES` in `core/system/restore.ts`), `files.ts` (`createFileSnapshot` internal), `whitelist.ts` (`whitelist · N domains` count line).
- `docs/ki/server/README.md`: Caddy inbound (`0.0.0.0:80`) and outbound (`UDP/TCP 53`); `api` forward target (`sudo -n /usr/bin/node /opt/nxd/commands/api/api-ctl.ts`).
- `docs/ki/server/01-architecture-and-flow.md`: expanded `/api/accounts/:accountId/...` route paths.
- `docs/ki/server/02-profiles-and-filtering.md`: `inspect` `whitelist · N domains` count-only output; `show-domains`/`del-domain` missing-store behavior vs `listOwnDomains`/`deleteOwnDomain`.
- `docs/ki/server/03-security-and-networking.md`: `sudoers-10-timeout` 60 minutes; `ratelimit.stats` logging on user and account limit refusals.
- `docs/ki/server/04-operations-and-deploy.md`: `deploy-apply.ts` line refs, `/opt/nxd/api/server/server.ts`, `VALID_ACTION` ref, one shared DynHost login.
- `docs/ki/server/05-monitoring-and-cli.md`: removed duplicate `status-page.ts` in `related_files`, `GET /api/accounts/:accountId/usage/:days`, `inspect` `whitelist · N domains` count line, `caddy-out` `UDP/TCP 53`.
- `docs/ki/server/06-conventions.md`: noted `commands` and `api-ctl` in `server/links` without `command-list.ts` entries.

**Evidence**:
- Verified: every edited statement against its cited source file and line in this session.
- Verified: independent docs review (`reviewer`, `full-review` profile) — round 1 found 2 low (both fixed), round 2 no findings (`.agents/reports/review-sync-kis.md`).
- Verified: secret-pattern grep on `git diff -- docs/ki/` clean.

**Unverified / open**:
- `docs/ki/server/04-operations-and-deploy.md:175-176` DR step 5 (`chown -R root:_dnsdist /opt/nxd/dns/data`, `chmod 750`) left unchanged because `core/system/restore.ts:252-256` and `docs/manual/05-recovery.md:104` still reference it — owner call to retire together.
- `docs/ki/README.md` still lists `api/` → `docs/ki/api/` as Planned — owner call when to promote it to Active.
- Live server state on `mini` (`/etc/sudoers.d/10-timeout`, `/etc/ufw/user.rules`) not in repo.

**Execution Rules**: KIs outrank code — only lines the code contradicted or omitted were updated.

**Current Status / TODOs**:
- [x] audit both Active domains
- [x] verify scout leads and apply KI edits
- [x] independent change review (round 2 clean)
- [x] work-log + archive + `sync-kis-state`

**Blockers**: None

**Files Modified**: docs/ki/core/01-shared-core.md, docs/ki/server/{README.md,01-architecture-and-flow.md,02-profiles-and-filtering.md,03-security-and-networking.md,04-operations-and-deploy.md,05-monitoring-and-cli.md,06-conventions.md}, docs/work-log.md, docs/work-log-archive/2026-12.md
**Plan**: None
**Git Context**: audited `dd89d63`
**Cycle**: Started 2026-12-11 14:10; Finished 2026-12-11 14:23; Plan rounds -; Change rounds 2; Owner steps -/-

**Verification Status**: Reviewed (docs) - no open findings
**Pushed**: With this commit
**Deployed**: Not needed
**Status**: Done

## [2026-12-10 14:23] [nxd] [main] core boring batch 23 — network events and WireGuard

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 23 (final batch) covers `core/system/events.ts`, `core/system/wireguard.ts` and `core/pure/wireguard.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-23-events-wireguard.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-23-events-wireguard.md) — owner pre-approved implementation; Complexity 5, plan review ran with 4 findings (1 high, 3 low), all fixed in the plan (`startVpnPoll` must be async/`Promise<NodeJS.Timeout>` because it awaits the `wg show` seed before `setInterval`); `check-plan.sh` prints `plan ok`.
- Split the ~400-line `streamLiveEvents` into seven verbatim module helpers and flatten the orchestrator; dedup the rotate/rollback peer preamble in `wireguard.ts`; lowercase plain-English comments.
- Strict TypeScript typing stays; every emitted string, stream/poll order, error path and timer behavior stays identical.

**Walkthrough Summary**:
- `core/system/events.ts` `streamLiveEvents` is now flat orchestration (~100 lines): tagger → clear/header → five `stream()` pushes (access.log WEB, kernel journalctl fan-out, sshd/sudo auth, files.log FILE) → `startLimitPoll`/`startDohPoll`/`await startVpnPoll` → `Promise.all` → three `clearInterval` calls, all in the original order.
- New module helpers are verbatim moves: `createAccessLogLineHandler`, `createKernelLineHandlers` (returns `{dotLine, firewallLine, outboundLine}` — fan-out order preserved at the call site), `createAuthLineHandler`, `createFileChangeLineHandler`, `startLimitPoll`, `startDohPoll`, and `async startVpnPoll` (seeds `handshakeByPublicKey` via `wg show` before arming the interval, awaited by the caller).
- Section-label comments stayed in `streamLiveEvents`; implementation comments (SYN note, seed-map note, poll-window clamp note, `every matching line prints`) traveled with their blocks. Plain-English comments lowercased; protocol/tag names (DoH, DoT, SSH, WEB, SUDO, FILE, VPN, LIMIT, FW, OUT, PTR, Node, WireGuard) keep real casing.
- `core/system/wireguard.ts`: new `resolvePeerWithPreviousKey` dedups the exact rotate/rollback preamble (`resolvePeer` + `required(peer.preSharedKey)` + `PRESHARED_KEY_PATTERN` check), called inside each `withFileLock` callback so error order is unchanged; peer-name sort now uses shared `compareStrings`; header comment lowercased.
- `core/pure/wireguard.ts`: header and `keep` comments lowercased only.
- Plan review: 4 findings fixed in the plan. Change review round 1: 1 style finding (historical `no longer` wording in the access.log comment) fixed to present tense.
- The roadmap completion-pass status now reads `B1-B23 done` — the full 23-batch series is complete.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: `node --check` clean on the three batch files — command output this session.
- Verified: focused tests pass 42/42 — command output this session.
- Verified: `npm run check` green — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: plan review 4 findings fixed; change review 1 style finding fixed — `.agents/reports/plan-review-core-boring-batch-23.md`, `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 23
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/system/{events,wireguard}.ts, core/pure/wireguard.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-23-events-wireguard.md

## [2026-12-10 13:56] [nxd] [main] core boring batch 22 — system services and public output

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 22 covers `core/system/caddy.ts`, `core/system/command-list.ts` and `core/system/status-page.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-22-system-services.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-22-system-services.md) — owner pre-approved implementation; Complexity 4, plan review ran with 2 low findings, both fixed in the plan (`profileKey` added to couplings, move range corrected to `:125-167`); `check-plan.sh` prints `plan ok`.
- Extract `collectProfileCards`/`stagePublicFonts`/`renderIndexHtml` verbatim out of `buildPublicPage`, and lowercase plain-English comments; every emitted string, file mode, and error stays identical.
- Strict TypeScript typing stays; `PROFILE_TEXT`/`COMMAND_LIST_TEXT` user-facing data untouched.

**Walkthrough Summary**:
- `core/system/status-page.ts` `buildPublicPage` is now flat orchestration (~55 lines): env parse → `requireUser` → `collectProfileCards` → empty-cards `not-found` → `mkdirSync` → `stagePublicFonts` → `renderIndexHtml` + write/chmod → live install → return.
- The three new module helpers are verbatim moves: the profile-card loop (with its `dl`/`sni` validation), the font check + both font copies + chmod loop, and the `@@TABS@@`/`@@CARDS@@` template splice with the `() => tabsHtml` function replacer.
- Plain-English comments lowercased across `status-page.ts`, `caddy.ts`, `command-list.ts`; `updateCaddy` was already flat and needed comments only. `PROFILE_TEXT`, `COMMAND_LIST_TEXT`, `ROOT_DOMAIN`, `GOMAXPROCS`, `ExecError`, `NxdError`, and other technical names keep real casing.
- Plan review: 2 low findings fixed in the plan. Change review round 1: no findings.
- The roadmap completion-pass status now reads `B1-B22 done`.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: `node --check` clean on the three batch files — command output this session.
- Verified: focused tests pass 36/36 — command output this session.
- Verified: `npm run check` green — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: plan review 2 low findings fixed; change review no findings — `.agents/reports/plan-review-core-boring-batch-22.md`, `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 22
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/system/{caddy,command-list,status-page}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-22-system-services.md

## [2026-12-10 13:42] [nxd] [main] core boring batch 21 — backup and recovery operations

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 21 covers `core/system/backups.ts`, `core/system/restore.ts`, `core/system/jobs.ts` and `core/system/updates.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-21-backup-recovery.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-21-backup-recovery.md) — owner pre-approved implementation; Complexity 3, plan review skipped per the Complexity 1-3 rule with the agent checklist run; `check-plan.sh` prints `plan ok`.
- Rename the `DatabaseSync` local, dedup the last-non-empty-line read, and lowercase plain-English comments; mounts, archives, decrypts, extracts, status writes, and check items stay unchanged.
- Strict TypeScript typing stays; no `any` drift and no behavior change.

**Walkthrough Summary**:
- `core/system/restore.ts` renames the read-only `DatabaseSync` local `db` to `database` (`isPreSplitStoreShape`, `prepare`, `close` updated).
- `core/system/backups.ts` gains a module-level `lastNonEmptyLine` helper; `diskFreeLine` and `freeSpaceText` (keeping its `.replace(/ /g, '')`) both use it — identical output.
- Plain-English comments lowercased across `backups.ts`, `restore.ts`, `jobs.ts`; `updates.ts` verified already clean and untouched. `PASS`/`FAIL`/`INFO`, `STORE_SCHEMA`, `SIZE`/`COUNT`/`FREE`/`TS`/`OK`/`ERR`/`MSG`, `.gpg`/`.age`, `gpg`/`age`/`tar`, and `dirent.isDirectory()` keep real casing.
- Change review round 1 found 1 style — one missed spot in `backups.ts` ("A failure only marks"); lowercased.
- The roadmap completion-pass status now reads `B1-B21 done`.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: `node --check` clean on the four batch files — command output this session.
- Verified: focused tests pass 42/42 — command output this session.
- Verified: `npm run check` green — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review 1 style finding, fixed in place — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 21
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/system/{backups,restore,jobs}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-21-backup-recovery.md

## [2026-12-10 13:37] [nxd] [main] core boring batch 20 — check files and status

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 20 covers `core/checks/files.ts`, `core/checks/lists.ts`, `core/checks/since.ts` and `core/checks/status.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-20-check-files-status.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-20-check-files-status.md) — owner pre-approved implementation; Complexity 2, plan review skipped per the Complexity 1-3 rule with the agent checklist run; `check-plan.sh` prints `plan ok`.
- Flatten the `parseSnapshotText` value extraction, rename one `readStore` callback parameter, and lowercase plain-English comments; snapshots, diffs, journal windows, and status parsing stay unchanged.
- Strict TypeScript typing stays; no `any` drift and no behavior change.

**Walkthrough Summary**:
- `core/checks/files.ts` `parseSnapshotText` now computes `rest`, `secondTabIndex`, and `value` as flat statements — identical `{key, value}` output for every line shape (same proven pattern as B17's `parseRateLimitEntries`).
- `core/checks/lists.ts` `readListSourcesStatus` uses `database` instead of `db` inside the `readStore` callback.
- Plain-English comments lowercased across `files.ts`, `lists.ts`, `since.ts`; `status.ts` verified already clean and untouched. `Files`, `Files-status`, `ExecError`, `TS`, `COUNT`, `FREE`, `KEY=value`, `_TRANSPORT=kernel`, and journalctl tokens keep real casing.
- Change review round 1: no findings.
- The roadmap completion-pass status now reads `B1-B20 done`.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: `node --check` clean on the four batch files — command output this session.
- Verified: focused tests pass 19/19 — command output this session.
- Verified: `npm run check` green — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 20
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/checks/{files,lists,since}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-20-check-files-status.md

## [2026-12-10 13:31] [nxd] [main] core boring batch 19 — check probes and machine data

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 19 covers `core/checks/machine.ts`, `core/checks/probes.ts`, `core/checks/ports.ts`, `core/checks/iptag.ts`, plus the shared `DOH_PROBE_QUERY` home in `core/pure/doh.ts` and its consumer `core/profiles/lifecycle.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-19-check-probes-machine.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-19-check-probes-machine.md) — owner pre-approved implementation; Complexity 3, plan review skipped per the Complexity 1-3 rule with the agent checklist run; `check-plan.sh` prints `plan ok`.
- Share the fixed DoH probe query via `core/pure/doh.ts`, flatten `processCommandName`'s tail ternary, move `pid` below its digit guard, and swap the ports-suffix `reduce` for `map`+`join`; lowercase plain-English comments.
- Strict TypeScript typing stays; probe arguments, parsers, cache behavior, and rendered output are unchanged.

**Walkthrough Summary**:
- `core/pure/doh.ts` gains `DOH_PROBE_QUERY` (the base64url `example.com` A query); `core/checks/probes.ts` and `core/profiles/lifecycle.ts` (`PROBE_QUERY = `dns=${DOH_PROBE_QUERY}``) build byte-identical URLs from it — the local literal copies are gone.
- `core/checks/machine.ts` `processCommandName` now uses two guard clauses instead of a nested ternary; `findTopProcess` computes `pid` only after the digit guard.
- `core/checks/probes.ts` `findUnexpectedListeningPorts` builds the UNEXPECTED suffix with `map`+`join('')` — same sorted `portKey ` strings, same empty case.
- Plain-English comments lowercased across `machine.ts`, `probes.ts`, `ports.ts`, `iptag.ts`; `MemAvailable`, `DoH`, `DoT`, `DNSSEC`, `UFW`, `UNEXPECTED`, operator names, and other technical names keep real casing.
- Change review round 1 found 1 style — two missed spots in `ports.ts` ("One journal fetch", "Throws ExecError"); both lowercased.
- The roadmap completion-pass status now reads `B1-B19 done`.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: `node --check` clean on all six touched files — command output this session.
- Verified: focused tests pass 55/55 — command output this session.
- Verified: `npm run check` green — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review 1 style finding, fixed in place — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 19
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/checks/{machine,probes,ports,iptag}.ts, core/pure/doh.ts, core/profiles/lifecycle.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-19-check-probes-machine.md

## [2026-12-10 13:16] [nxd] [main] core boring batch 18 — check collectors

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 18 covers `core/checks/check.ts`, `core/checks/details.ts`, `core/checks/domain.ts` and `core/checks/profile.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-18-check-collectors.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-18-check-collectors.md) — owner pre-approved implementation; Complexity 2, plan review skipped per the Complexity 1-3 rule with the agent checklist run; `check-plan.sh` prints `plan ok`.
- Comment-only cleanup: lowercase the remaining capitalized plain-English comments; probes, store reads, check rows, and rendered output stay unchanged.
- Strict TypeScript typing stays; no `any` drift and no probe, row, or message change.

**Walkthrough Summary**:
- Plain-English comments lowercased across `check.ts` and `domain.ts` — probe comments, the Bundle row drift note, and header prose; `details.ts` and `profile.ts` were already clean and untouched.
- Technical names keep real casing: `MemAvailable`, `DoH`, `DoT`, `DNS`, `DNSSEC`, `SSD`, `CPU`, `MANIFEST`, `SafeSearch`, `Disk`.
- Change review round 1 found 1 low — two missed spots (`check.ts` "Any drift", `domain.ts` "An `answer`"); both lowercased, no re-review needed for a comment-only low.
- The roadmap completion-pass status now reads `B1-B18 done`.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: `node --check` clean on the touched files — command output this session.
- Verified: focused tests pass 59/59 — command output this session.
- Verified: `npm run check` green — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review 1 low finding, fixed in place — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 18
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/checks/{check,domain}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-18-check-collectors.md

## [2026-12-10 13:20] [nxd] [main] core boring batch 17 — rate and usage data

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 17 covers `core/dnsdist/ratelimit.ts`, `core/dnsdist/stats.ts`, `core/dnsdist/usage.ts` and `core/system/status-stats.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-17-rate-usage-data.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-17-rate-usage-data.md) — owner pre-approved implementation; Complexity 3, plan review skipped per the Complexity 1-3 rule with the agent checklist run; `check-plan.sh` prints `plan ok`.
- Flatten the nested value parse in `parseRateLimitEntries` and lowercase plain-English comments; the plan's second simplification was reverted after review proved it changed behavior.
- Strict TypeScript typing stays; no `any` drift and no file read, aggregation, retention rule, stats.json output, or error change.

**Walkthrough Summary**:
- `core/dnsdist/ratelimit.ts` `parseRateLimitEntries` now computes `remainder`, `secondEqualsIndex`, and `value` as flat statements instead of nested `if` blocks; `{key, value}` output is identical for every line shape.
- Change review round 1 caught that `num: parseLeadingNumber(value)` was not identical to `parseLeadingNumber(`${value} ${key}`)`: `parseLeadingNumber` skips leading whitespace, so an empty value with a digit-leading key parsed the key's digits. The combined-string parse was restored; the plan was updated to record the revert.
- Plain-English comments lowercased across `ratelimit.ts`, `stats.ts`, `usage.ts`, and `status-stats.ts`; `_all`, `DoH`, `dnsdist`, `maintenance()`, `NxdError`, `accountId`, and other technical names keep their real casing.
- The roadmap completion-pass status now reads `B1-B17 done`.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: `node --check` clean on all four batch files — command output this session.
- Verified: focused tests pass 31/31 — command output this session.
- Verified: `npm run check` green after editing — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 found 1 medium (reverted), round 2 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 17
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/dnsdist/{ratelimit,stats,usage}.ts, core/system/status-stats.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-17-rate-usage-data.md

## [2026-12-10 13:01] [nxd] [main] core boring batch 16 — dnsdist service operations

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 16 covers `core/dnsdist/dnsdist.ts`, `core/dnsdist/certs.ts`, `core/dnsdist/debug.ts` and `core/dnsdist/limits.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-16-dnsdist-service-operations.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-16-dnsdist-service-operations.md) — owner pre-approved implementation; Complexity 3, plan review skipped per the Complexity 1-3 rule with the agent checklist run; `check-plan.sh` prints `plan ok`.
- Use full-word names inside store callbacks and lowercase plain-English comments; the limit map stays a one-line `new Map(rows.map(...))` because it already reads clearer than a loop.
- Strict TypeScript typing stays; no `any` drift and no command, install, store row, transaction, audit text, error kind or message, restart, or file-mode change.

**Walkthrough Summary**:
- `core/dnsdist/debug.ts` `writeStore` callback parameter `db` is now `database`; `deleteDebugRows`/`insertDebugRow` calls updated.
- `core/dnsdist/limits.ts` `readStore` and `writeStore` callback parameters `db` are now `database`; `getAccountRow`/`getUserRow`/`deleteLimitRow`/`setLimitRow` calls updated. `readLimitMap` keeps its one-line map construction per the plan.
- Plain-English comments lowercased across the four files, including sentence starts after periods and doc-comment verbs; identifiers, command names, file names, dnsdist/DoT/DoH terms, owner and group names, and technical names keep their real casing.
- The roadmap completion-pass status now reads `B1-B16 done`.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: `node --check` clean on all four batch files — command output this session.
- Verified: focused tests pass 19/19 — command output this session.
- Verified: `npm run check` green after editing — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 16
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/dnsdist/{dnsdist,certs,debug,limits}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-16-dnsdist-service-operations.md

## [2026-12-10 12:58] [nxd] [main] core boring batch 15 — profiles and profile access

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 15 covers `core/profiles/lifecycle.ts`, `core/profiles/mobileconfig.ts`, `core/dnsdist/doh.ts` and `core/dnsdist/dot.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-15-profiles-profile-access.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-15-profiles-profile-access.md) — owner pre-approved implementation; Complexity 4, plan review round 1 no findings; `check-plan.sh` prints `plan ok`.
- Share the fixed DoH probe query as one constant, use direct guard clauses for the name validators, full-word database names inside store callbacks, and lowercase plain-English comments.
- Strict TypeScript typing stays; no `any` drift and no validation rule, store row, transaction, audit text, error kind or message, probe URL, wire format, or ordering change.

**Walkthrough Summary**:
- `core/profiles/lifecycle.ts` gains a `PROBE_QUERY` constant for the fixed `dns=AAABAAABAAAAAAAAB2V4YW1wbGUDY29tAAABAAE` probe query; the probe URL and the curl-shaped `ExecError` argv both build from it, keeping the final strings byte-identical.
- The name-validation check is now a direct `!isValidAccountId(account) || !isValidUserName(user) || !isValidName(profile)` guard instead of a negated `&&` chain; same validators, same order, same error.
- Every `readStore`/`writeStore` callback parameter named `db` is now `database`, including the `opts.checks` type signature.
- `core/dnsdist/doh.ts`, `core/dnsdist/dot.ts` and `core/profiles/mobileconfig.ts` got comment-only lowercase sweeps; wire-format comments keep their technical content (labels, flags, counts) in lowercase prose.
- The roadmap completion-pass status now reads `B1-B15 done`.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: `node --check` clean on all four batch files — command output this session.
- Verified: focused tests pass 37/37 — command output this session.
- Verified: `npm run check` green after editing — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 15
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/profiles/{lifecycle,mobileconfig}.ts, core/dnsdist/{doh,dot}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-15-profiles-profile-access.md

## [2026-12-10 12:50] [nxd] [main] core boring batch 13 — accounts and partners

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 13 covers `core/accounts/accounts.ts`, `core/accounts/lifecycle.ts`, `core/partners/partners.ts` and `core/partners/lifecycle.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-13-accounts-partners.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-13-accounts-partners.md) — owner pre-approved implementation; Complexity 3, plan review skipped per the Complexity 1-3 rule with the agent checklist run; `check-plan.sh` prints `plan ok`.
- Use full-word database names inside store callbacks, build the delete-account user suffix with a plain joined string, and lowercase plain-English comments.
- Strict TypeScript typing stays; no `any` drift and no validation rule, store row, transaction, audit text, error kind or message, summary field, or ordering change.

**Walkthrough Summary**:
- Every `readStore`/`writeStore` callback parameter named `db` is now `database` across the four files, with the row calls inside updated to match.
- `deleteAccount`'s conflict message now builds the user suffix with `users.join(' ') + ' '` instead of mapping each name to a trailing-space string; the message text is byte-identical because the branch only runs when users exist.
- Plain-English comments were lowercased, including sentence starts after periods and doc-comment verbs like `Adds`/`Sets`/`Deletes`/`Data`; identifiers and technical names keep their real casing.
- The roadmap completion-pass status now reads `B1-B13 and B14 done`.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: `node --check` clean on all four batch files — command output this session.
- Verified: focused tests pass 21/21 — command output this session.
- Verified: `npm run check` green after editing — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 13
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/accounts/{accounts,lifecycle}.ts, core/partners/{partners,lifecycle}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-13-accounts-partners.md

## [2026-12-10 12:47] [nxd] [main] core boring batch 12 — network update jobs

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 12 covers `core/lists/fetch.ts`, `core/dnsdist/safesearch.ts`, `core/system/safesearch.ts` and `core/system/dyndns.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-12-network-update-jobs.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-12-network-update-jobs.md) — owner pre-approved implementation; Complexity 3, plan review skipped per the Complexity 1-3 rule with the agent checklist run; `check-plan.sh` prints `plan ok`.
- Pass the list-row reader directly instead of wrapping it, build the SafeSearch address set in a plain loop, use full-word database names, and lowercase plain-English comments.
- Strict TypeScript typing stays; no `any` drift and no fetch, redirect, file, store row, audit text, dig argument, SafeSearch row, DynHost request, log line, or error change.

**Walkthrough Summary**:
- `updateLists` now passes `listListSourceRows` directly to both `readStore` calls and names the open store `database`; the catalog sync, per-URL fetch loop, health guards, orphan sweep, and blocklist rebuild are unchanged.
- `resolveSafeSearchAddresses` fills a `Set` in a plain loop and returns the sorted unique addresses exactly as before.
- `updateSafeSearchAddresses` names its store callback parameter `database`.
- Plain-English comments were lowercased across the four files; identifiers, URLs, header names, and technical terms keep their real casing.
- The roadmap completion-pass status now reads `B1-B12 and B14 done`.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: `node --check` clean on all four batch files — command output this session.
- Verified: focused tests pass 40/40 — command output this session.
- Verified: `npm run check` green after editing — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 12
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/lists/fetch.ts, core/dnsdist/safesearch.ts, core/system/{safesearch,dyndns}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-12-network-update-jobs.md

## [2026-12-10 12:35] [nxd] [main] core boring batch 11 — list rules and catalogs

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 11 covers `core/lists/blocklist.ts`, `core/lists/sources.ts`, `core/lists/whitelist.ts` and `core/lists/provenance.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-11-list-rules-catalogs.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-11-list-rules-catalogs.md) — owner pre-approved implementation; Complexity 4 with independent plan review round 1 no findings; `check-plan.sh` prints `plan ok`.
- Turn `buildBlocklistEntries` into a named generator, read the ancestor stack top once in the merge loop, drop the catalog restatement comment, and lowercase plain-English comments.
- Strict TypeScript typing stays; no `any` drift and no list file, store row, CDB record, stats counter, sort order, error, or file-format change.

**Walkthrough Summary**:
- `buildBlocklistEntries` is now a named `function*` generator instead of an arrow function that returned an inner `createEntryGenerator()` closure; the temporary sort database, transaction, merge query, yield shape, and cleanup are unchanged.
- The ancestor-stack loop keeps one `ancestor` local read from `ancestorStack.at(-1)` and pops while it is not a domain ancestor of the current row; the effective below-mask math is the same.
- `sources.ts` lost the comment that restated the URL→category map and the parenthetical about the removed unfiltered profile; `buildListFileName` and `PROFILE_CATEGORY_SETS` are untouched.
- `db` became `database` in the store callback; plain-English comments were lowercased in all four files while identifiers and technical names keep their real casing.
- The roadmap completion-pass status now reads `B1-B11 and B14 done`.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: plan review round 1 no findings — subagent return this session.
- Verified: `node --check` clean on all four batch files — command output this session.
- Verified: focused tests pass 29/29 — command output this session.
- Verified: `npm run check` green after editing — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 11
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/lists/{blocklist,sources,whitelist,provenance}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-11-list-rules-catalogs.md

## [2026-12-10 12:14] [nxd] [main] core boring batch 14 — user records and lifecycle

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 14 covers `core/users/users.ts`, `core/users/lifecycle.ts`, `core/users/own-domains.ts` and `core/users/users-cdb.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-14-user-records-lifecycle.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-14-user-records-lifecycle.md) — owner pre-approved implementation; Complexity 5 with independent plan review rounds 1-3; `check-plan.sh` prints `plan ok`.
- Share one internal helper for the stats and threat-log flag writes, return own-domain targets directly, simplify the rule-cap check and sort comparator, flatten the qps parser, and use full-word database names.
- Strict TypeScript typing stays; no `any` drift and no store row, audit text, error, own-domain rule, CDB key/value, record order, duplicate-key, path, or format change.

**Walkthrough Summary**:
- `setUserStats` and `setUserThreatlog` now share one internal `setUserProfileFlag` helper; the mode check, user-existence check, flag write, audit line, and off-mode row cleanup run in the same order with the same texts.
- `resolveOwnTarget` returns a complete target object from each branch instead of mutating a default object; the validation order is unchanged.
- The rule-cap check is a direct `>=` comparison, the sort comparator uses one `ownDomainKindOrder` helper, and `parseQpsLimit` uses early returns.
- Store callback parameters use `database` instead of `db` across the four files.
- Plain-English comments were lowercased, including sentence starts after periods; identifiers and technical names keep their real casing.
- The roadmap completion-pass status now reads `B1-B10 and B14 done`.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: plan review round 3 no findings — `.agents/reports/plan-review-core-boring-batch-14.md` this session.
- Verified: `node --check` clean on all four batch files — command output this session.
- Verified: focused tests pass 44/44 — command output this session.
- Verified: `npm run check` green after editing — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 2 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 14
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/users/{users,lifecycle,own-domains,users-cdb}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-14-user-records-lifecycle.md
**Git Context**: `6bc82a5` clarify cdb build flow (head before this batch)
**Cycle**: Started 2026-12-10 11:45; Finished -; Plan rounds 3; Change rounds 2; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-10 11:34] [nxd] [main] core boring batch 10 — cdb build and decisions

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 10 covers `core/cdb/write.ts`, `core/cdb/bundle.ts`, `core/cdb/decide.ts`, plus the shared file helper and installer contracts they now reuse.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-10-cdb-build-decisions.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-10-cdb-build-decisions.md) — owner pre-approved implementation; Complexity 5 with independent plan review rounds 1-3; `check-plan.sh` prints `plan ok`.
- Widen the shared atomic writer for binary data, reuse the existing dnsdist-owned installer for bundle files, keep one directory-install helper, and flatten record counting and version pruning.
- Strict TypeScript typing stays; no `any` drift and no cdb byte, bundle layout, manifest, verification, pruning, lock, decision, error, output, export, path, or format change.

**Walkthrough Summary**:
- `atomicWrite` now accepts `string | Uint8Array`; `writeCdbImage` uses it instead of keeping a second binary copy of the same temporary-write logic.
- `publishBundle` reuses `installDnsdistOwnedFile` for supplied files and MANIFEST, and uses one local helper for the two bundle directory installs.
- Bundle verification counts records with iterator `reduce`; version pruning uses a plain loop before the same descending sort.
- 27 plain-English comments were lowercased across the cdb files; the dnsdist header now names bundle publishing as an installer caller.
- Matching KI rows now describe the widened atomic writer and the shared installer accurately.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: plan review round 3 no findings — `.agents/reports/plan-review-core-boring-batch-10.md` this session.
- Verified: `node --check` clean on all changed source files — command output this session.
- Verified: focused tests pass 51/51 — command output this session.
- Verified: `npm run check` green after editing — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 10
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/cdb/{bundle,decide,write}.ts, core/dnsdist/dnsdist.ts, core/runtime/fsx.ts, docs/ki/core/01-shared-core.md, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-10-cdb-build-decisions.md
**Git Context**: `d8a6cb8` clean cdb format comments (head before this batch)
**Cycle**: Started 2026-12-10 10:39; Finished -; Plan rounds 3; Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-10 10:39] [nxd] [main] core boring batch 9 — cdb format

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 9 covers `core/cdb/names.ts`, `core/cdb/records.ts` and `core/cdb/read.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-9-cdb-format.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-9-cdb-format.md) — owner pre-approved implementation; Complexity 1 means no independent plan review; `check-plan.sh` prints `plan ok`.
- These are low-level binary wire-format files and their structure is already explicit, so this batch only lowercases plain-English comments.
- Strict TypeScript typing stays; no `any` drift and no cdb byte, wire, lookup, corruption, error, output, export, path, or format change.

**Walkthrough Summary**:
- No structural code edit was made; the wire-format parsing, encoding, probing, iteration, and tolerant header counting were already explicit.
- 19 plain-English comments were lowercased across the three files.
- DNS, cdb, Lua, file names, identifiers, byte-format labels, and technical names keep their real casing.
- All cdb bytes, lookup behavior, corruption handling, error text, exported names, and return values stay untouched.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: the existing cdb tests cover wire names, user records, lookup, iteration, corruption, and header counts — `tests/core/cdb/` test files read this session.
- Verified: `node --check` clean on all three batch files — command output this session.
- Verified: focused tests pass 20/20 — command output this session.
- Verified: `npm run check` green after editing — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 9
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/cdb/{names,records,read}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-9-cdb-format.md
**Git Context**: `7fb345d` clarify store policy tables (head before this batch)
**Cycle**: Started 2026-12-10 10:39; Finished -; Plan rounds 0 (Complexity 1, plan review skipped); Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-10 06:39] [nxd] [main] core boring batch 8 — store policy tables

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 8 covers `core/store/tables/debug.ts`, `core/store/tables/limits.ts` and `core/store/tables/own-domains.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-8-store-policy-tables.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-8-store-policy-tables.md) — owner pre-approved implementation; Complexity 2 means no independent plan review; `check-plan.sh` prints `plan ok`.
- Rename standalone internal database parameters to full words, flatten the own-domain selector return, and lowercase plain-English comments.
- Strict TypeScript typing stays; no `any` drift and no SQL, schema, row, error, output, export, path, or format change.

**Walkthrough Summary**:
- Standalone internal `db` parameters now use the full word `database` in all three table files; the edit used a word boundary, so unrelated names stayed untouched.
- `validateOwnRuleSelector` now returns its empty case in a plain guard before returning the rule object.
- 7 plain-English comments were lowercased in `limits.ts` and `own-domains.ts`; SQL terms, filenames, identifiers, and technical names keep their real casing.
- Exact SQL text, parameter order, row order, exported names, validation, and error text stay untouched.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: the existing SQLite tests cover debug, limit, own-domain, insert, count, and delete-row behavior — `tests/core/store/db.test.ts` read this session.
- Verified: `node --check` clean on all three batch files — command output this session.
- Verified: focused tests pass 19/19 — command output this session.
- Verified: `npm run check` green after editing — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 8
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/store/tables/{debug,limits,own-domains}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-8-store-policy-tables.md
**Git Context**: `e0c9f26` clarify store identity tables (head before this batch)
**Cycle**: Started 2026-12-10 06:39; Finished -; Plan rounds 0 (Complexity 2, plan review skipped); Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-10 06:25] [nxd] [main] core boring batch 7 — store identity tables

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 7 covers `core/store/tables/accounts.ts`, `core/store/tables/users.ts` and `core/store/tables/partners.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-7-store-identity-tables.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-7-store-identity-tables.md) — owner pre-approved implementation; Complexity 2 means no independent plan review; `check-plan.sh` prints `plan ok`.
- Rename internal database parameters to full words, make profile filtering and credential validation more explicit, and lowercase plain-English comments.
- Strict TypeScript typing stays; no `any` drift and no SQL, schema, row, error, output, export, path, or format change.

**Walkthrough Summary**:
- Internal `db` parameters now use the full word `database` in all three table files.
- `listProfileRows` builds its SQL filter with a default value and one plain `if` step.
- `updateProfileCredentialField` keeps its runtime guard through one small accepted-field constant; direct comparisons cannot pass strict TypeScript because the parameter is already typed as the union.
- 9 plain-English comments were lowercased across the three files; SQL terms, filenames, identifiers, and technical names keep their real casing.
- Exact SQL text, parameter order, row order, exported names, and error text stay untouched.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: the existing SQLite tests cover account, user, profile, partner, stats, and credential-row behavior — `tests/core/store/db.test.ts` read this session.
- Verified: `node --check` clean on all three batch files — command output this session.
- Verified: focused tests pass 19/19 — command output this session.
- Verified: `npm run check` green after editing — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 2 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 7
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/store/tables/{accounts,users,partners}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-7-store-identity-tables.md
**Git Context**: `2eebfaa` clarify store publish flow (head before this batch)
**Cycle**: Started 2026-12-10 06:25; Finished -; Plan rounds 0 (Complexity 2, plan review skipped); Change rounds 2; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-10 06:07] [nxd] [main] core boring batch 6 — store publish path

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 6 covers `core/store/publish.ts`, `core/store/tables/lists.ts` and `core/store/tables/safesearch.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-6-store-publish-path.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-6-store-publish-path.md) — owner pre-approved implementation; independent plan review round 2 had no findings; `check-plan.sh` prints `plan ok`.
- Share exact temporary-directory cleanup, remove duplicated entry construction and one extra generator wrapper, flatten small logic, and lowercase plain-English comments.
- Strict TypeScript typing stays; no `any` drift and no bundle, publish, audit, schema, row, error, output, export, path, cleanup, or format change.

**Walkthrough Summary**:
- `collectSampledEntries` is now one direct generator; lazy evaluation, sample order, yielded order, and the sample limit stay unchanged.
- `withTemporaryDirectory` now owns the exact temporary-directory cleanup pattern inside `publish.ts`; prefixes, write order, publish order, and cleanup timing stay unchanged.
- `buildUsersAndConfigCdbInputs` removes the duplicated users/config entry construction while keeping the original build order.
- `publishFullCdbBundle` uses `return await` so the database still closes only after publishing finishes.
- `buildConfigCdbEntries` builds `statkeys` in one plain loop; `syncListSourceRows` uses a guard-style missing-source branch.
- 12 plain-English comments were lowercased across the three files; identifiers, SQL terms, file names, and technical names keep their real casing.
- Publish member arrays stay explicit because their order is intentional and differs from write order.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: plan review round 2 no findings — `.agents/reports/plan-review-core-boring-batch-6.md` this session.
- Verified: existing publish tests inspect the exact `statkeys` value and bundle files — `tests/core/store/publish.test.ts` read this session.
- Verified: `node --check` clean on all three batch files — command output this session.
- Verified: focused tests pass 32/32 — command output this session.
- Verified: `npm run check` green after editing — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 6
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/store/publish.ts, core/store/tables/{lists,safesearch}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-6-store-publish-path.md
**Git Context**: `b7f6236` clarify store engine flow (head before this batch)
**Cycle**: Started 2026-12-10 06:07; Finished -; Plan rounds 2 (Complexity 5, plan review run); Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-10 05:51] [nxd] [main] core boring batch 5 — store engine

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 5 covers `core/store/db.ts`, `core/store/schema.ts`, `core/store/guards.ts` and `core/store/rows.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-5-store-engine.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-5-store-engine.md) — owner pre-approved implementation; Complexity 3 means no independent plan review; `check-plan.sh` prints `plan ok`.
- Flatten one legacy-shape check, keep the explicit row-insert code unchanged, and lowercase plain-English comments.
- Strict TypeScript typing stays; no `any` drift and no schema, migration, permission, transaction, backup, row, error, output, export, or format change.

**Walkthrough Summary**:
- `isPreSplitStoreShape` now reads the legacy limits-key row into a named constant before the early return.
- The explicit repeated row-insert blocks stay unchanged; no new abstraction was added.
- `guards.ts` already had no comment or control-flow cleanup to make.
- 12 plain-English comments were lowercased across `db.ts`, `schema.ts` and `rows.ts`; identifiers, SQL terms, and technical names keep their real casing.
- Schema text and order, migrations, orphan sweep, permissions, transaction order, backup behavior, row order, and error text stay untouched.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: the existing store tests use real SQLite files and cover the refusal, migration, transaction, permission, and row swap paths — `tests/core/store/db.test.ts` read this session.
- Verified: `node --check` clean on all four batch files — command output this session.
- Verified: focused tests pass 19/19 — command output this session.
- Verified: `npm run check` green after editing — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 5
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/store/{db,schema,rows}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-5-store-engine.md
**Git Context**: `af05779` flatten pure helper control flow (head before this batch)
**Cycle**: Started 2026-12-10 05:51; Finished -; Plan rounds 0 (Complexity 3, plan review skipped); Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-10 00:01] [nxd] [main] core boring batch 4 — pure shared helpers

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 4 covers `core/pure/validate.ts`, `core/pure/format.ts` and `core/pure/doh.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-4-pure-shared-helpers.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-4-pure-shared-helpers.md) — owner pre-approved implementation; Complexity 3 means no independent plan review; `check-plan.sh` prints `plan ok`.
- Build one user-visible row in plain steps, make field and regex-rule construction explicit, and lowercase plain-English comments.
- Strict TypeScript typing stays; no `any` drift and no validation, parsing, number, date, URL, output, export, or format change.

**Walkthrough Summary**:
- `listsRowText` now builds the row in straight steps: age, domain count, base row, failed count, stale count.
- `splitFields` now uses an explicit last-field branch and a plain present/missing branch; the returned arrays are unchanged.
- `parseOwnDomain` now builds its exact or regex pattern in a named local before the returned object; the pattern text is unchanged.
- 57 plain-English comments were lowercased across the three files; identifiers, output labels, and technical names keep their real casing.
- Exact numeric, regex, Unicode, DNS, date, URL, validation, and output semantics stay untouched.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: the existing pure-helper tests pin `splitFields` arrays and `listsRowText` output — `tests/core/pure/format.test.ts` read this session.
- Verified: `node --check` clean on all three batch files — command output this session.
- Verified: focused tests pass 31/31 — command output this session.
- Verified: `npm run check` green after editing — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 4
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/pure/{validate,format,doh}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-4-pure-shared-helpers.md
**Git Context**: `2c49ef1` refactor process and file primitives (head before this batch)
**Cycle**: Started 2026-12-10 00:01; Finished -; Plan rounds 0 (Complexity 3, plan review skipped); Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 23:30] [nxd] [main] core boring batch 3 — process and file primitives

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 3 covers `core/runtime/exec.ts`, `core/runtime/exec-pipe.ts`, `core/runtime/exec-stream.ts` and `core/runtime/fsx.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-3-process-file-primitives.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-3-process-file-primitives.md) — owner pre-approved implementation; independent plan review round 2 had no findings; `check-plan.sh` prints `plan ok`.
- Remove a partial-object type cast, flatten nested stream-mode choices, make stale lock removal explicit, and lowercase plain-English comments.
- Strict TypeScript typing stays; no `any` drift and no process, pipe, stream, lock, error, timeout, output, export, or format change.

**Walkthrough Summary**:
- `launchChild` now builds one complete typed object literal; `Promise.withResolvers` supplies the `done` promise before the literal exists.
- Pipe stdin/stdout mode selection now uses defaults plus explicit `if` statements instead of nested ternaries; the truth table is unchanged.
- Middle-stage merged stderr is selected once and reused for piping and teardown.
- Lock reclaim now computes the read-only `lockCanBeReclaimed` precondition separately, then calls `forceRemoveFile` as a visible mutation step.
- 31 plain-English comments were lowercased across the four files; identifiers, output labels, and technical names keep their real casing.
- `exec-stream.ts` needed only the comment casing edit; its control flow was already flat.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: plan review round 2 no findings — `.agents/reports/plan-review-core-boring-batch-3.md` this session.
- Verified: the pinned Node runtime exposes `Promise.withResolvers` — command output this session.
- Verified: `node --check` clean on all four batch files — command output this session.
- Verified: focused tests pass 38/38 — command output this session.
- Verified: `npm run check` green after editing — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 3
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/runtime/{exec,exec-pipe,exec-stream,fsx}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-3-process-file-primitives.md
**Git Context**: `097d2a8` refactor command runtime comments (head before this batch)
**Cycle**: Started 2026-12-09 23:30; Finished -; Plan rounds 2 (Complexity 4, plan review run); Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 23:19] [nxd] [main] core boring batch 2 — command runtime

**Objective & Rationale**: owner request — continue the zero-behavior core boring-code cleanup; Batch 2 covers `core/runtime/cli.ts`, `core/runtime/context.ts` and `core/runtime/config.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-2-command-runtime.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-2-command-runtime.md) — owner pre-approved implementation; `check-plan.sh` prints `plan ok`.
- Lowercase plain-English comments in the three command-runtime files and mark Batch 2 in the roadmap.
- Strict TypeScript typing stays; no `any` drift and no behavior, output, path, export, or format change.

**Walkthrough Summary**:
- Lowercased plain-English prose in 18 comments across `cli.ts`, `context.ts` and `config.ts`; identifiers, output labels and technical names keep their real casing.
- The three files already used straight, linear control flow, so no structural edit was needed.
- No exported-name, input, confirmation, realpath, error, EPIPE, sudo, path, parse, merge, output, or type change.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: owner confirmed the main target is straight, linear, explicit boring code — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: `node --check` clean on all three batch files — command output this session.
- Verified: focused tests pass 7/7 — command output this session.
- Verified: `npm run check` green after editing — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; straight, linear, explicit code; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 2
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/runtime/{cli,context,config}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-2-command-runtime.md
**Git Context**: `d631f9d` start core boring-code pass (head before this batch)
**Cycle**: Started 2026-12-09 23:19; Finished -; Plan rounds 0 (Complexity 1, plan review skipped); Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 23:03] [nxd] [main] core boring batch 1 — runtime base

**Objective & Rationale**: owner request — continue the zero-behavior core readability cleanup with stricter attention to lowercase comments, plain structure, dead code, and unnecessary abstraction; Batch 1 covers `core/runtime/node.ts`, `core/runtime/errors.ts`, `core/runtime/bin.ts` and `core/runtime/signals.ts`.

**Implementation Plan Summary**:
- Plan: [core-boring-batch-1-runtime-base.md](file:///Users/markus/nxd/.agents/plans/core-boring-batch-1-runtime-base.md) — owner pre-approved implementation; `check-plan.sh` prints `plan ok`.
- Lowercase the remaining plain-English comments in the runtime base files and record the follow-up series in `docs/plans/roadmap.md`.
- Strict TypeScript typing stays; no `any` drift and no behavior, output, path, export, or format change.

**Walkthrough Summary**:
- Lowercased two plain-English comment starts in `core/runtime/signals.ts`; `node.ts`, `errors.ts` and `bin.ts` already had no comment cleanup left.
- Recorded the boring-code completion pass in the roadmap with the full target: straight, linear, explicit code, guard clauses, full-word names, small focused modules, no nested ternaries, dense chains, hidden behavior or clever shortcuts.
- No exported-name, signal, exit-code, cleanup, path, error, output, or type change.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: owner clarified that `nxd` keeps strict TypeScript types — owner message this session.
- Verified: owner confirmed the main target is straight, linear, explicit boring code — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: baseline `npm run check` passed before editing — typecheck + lint + prettier + 803/803 tests, command output this session.
- Verified: `node --check` clean on all four batch files — command output this session.
- Verified: focused tests pass 8/8 — command output this session.
- Verified: `npm run check` green after editing — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 2 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; lowercase plain-English comments while identifiers and technical names keep their real casing; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 1
- [x] `npm run check` green
- [x] change review
- [ ] commit + push
- [ ] owner deploy after the series or when convenient

**Blockers**: None

**Files Modified**: core/runtime/signals.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-boring-batch-1-runtime-base.md
**Git Context**: `9d90f42` finalize legacy key cleanup (head before this batch)
**Cycle**: Started 2026-12-09 23:03; Finished -; Plan rounds 0 (Complexity 1, plan review skipped); Change rounds 2; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 22:07] [nxd] [main] core style batch 22 — system services and public output

**Objective & Rationale**: owner request — continue the 23-batch zero-behavior cleanup of `core/`; Batch 22 covers the three files `core/system/caddy.ts`, `core/system/command-list.ts` and `core/system/status-page.ts`.

**Implementation Plan Summary**:
- Plan: [core-style-batch-22-system-services-and-public-output.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-22-system-services-and-public-output.md) — owner pre-approved implementation.
- Tightens the three file headers keeping every fact, and hoists the `asObject`/`numberOrNull`/`stringOrNull` helpers out of `parseCaddyLogEntry` to module level.
- Marks Batch 22 as in progress in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Implemented the cleanup with no exported-name, emit-line, argv/env, mode, path, HTML, error, output, or `COMMAND_LIST_TEXT` change.
- Tightened the three file headers keeping every fact; all useful spec comments kept; the log-entry field picks read as module-level helpers.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `node --check` clean on all three files — command output this session.
- Verified: focused tests pass 33/33 — command output this session.
- Verified: `npm run check` green — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; owner waived Finnish walkthroughs for the remaining batches — use short plain-English summaries; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 22
- [x] `npm run check` green
- [x] change review
- [x] handoff with walkthrough
- [ ] commit + push

**Blockers**: None

**Files Modified**: core/system/{caddy,command-list,status-page}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-22-system-services-and-public-output.md
**Git Context**: `cae7950` refactor backup operations (head)
**Cycle**: Started 2026-12-09 22:07; Finished -; Plan rounds 0 (Complexity 3, plan review skipped); Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 21:57] [nxd] [main] core style batch 21 — backup and recovery operations

**Objective & Rationale**: owner request — continue the 23-batch zero-behavior cleanup of `core/`; Batch 21 covers the four backup and recovery files `core/system/backups.ts`, `core/system/restore.ts`, `core/system/jobs.ts` and `core/system/updates.ts`.

**Implementation Plan Summary**:
- Plan: [core-style-batch-21-backup-and-recovery-operations.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-21-backup-and-recovery-operations.md) — owner pre-approved implementation; `check-plan.sh` prints `plan ok`.
- Tightens the four file headers keeping every fact, and flattens two conditional picks — the `files.tgz` fail-note pick into `if`/`else if`/`else` and the tag-name accept into `if` guards.
- Marks Batch 21 as in progress in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Implemented the cleanup with no exported-name, path-list, archive/member, job-status KEY=, update-status, output-line, error, or test change.
- Tightened the four file headers keeping every fact; all useful spec comments kept; the `files.tgz` fail-note pick and the tag-name accept read as `if`/`else if`/`else` on the same conditions.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — owner message this session.
- Verified: `node --check` clean on all four files — command output this session.
- Verified: focused tests pass 84/84 — command output this session.
- Verified: `npm run check` green — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; owner waived Finnish walkthroughs for the remaining batches — use short plain-English summaries; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 21
- [x] `npm run check` green
- [x] change review
- [x] handoff with walkthrough
- [ ] commit + push

**Blockers**: None

**Files Modified**: core/system/{backups,restore,jobs,updates}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-21-backup-and-recovery-operations.md
**Git Context**: `e2b4e1a` refactor check files (head)
**Cycle**: Started 2026-12-09 21:57; Finished -; Plan rounds 2 (Complexity 4, independent plan review); Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 21:15] [nxd] [main] core style batch 20 — check files and status

**Objective & Rationale**: owner request — continue the 23-batch zero-behavior cleanup of `core/`; Batch 20 covers the four check files `core/checks/files.ts`, `core/checks/lists.ts`, `core/checks/since.ts` and `core/checks/status.ts`.

**Implementation Plan Summary**:
- Plan: [core-style-batch-20-check-files-and-status.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-20-check-files-and-status.md) — owner pre-approved implementation; `check-plan.sh` prints `plan ok`.
- Tightens the four file headers keeping every fact, and flattens the one conditional-ternary spot — the `changes` pick in `writeFileCheckResult` — into `if`/`else` style.
- Marks Batch 20 as in progress in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Implemented the cleanup with no exported-name, snapshot/diff/file-name/status/window/list-classification/KEY=-parse, path, credential, file-format, error, output, or test change.
- Tightened the four file headers keeping every fact; all useful spec comments kept; the `changes` pick reads as `if`/`else` on the same condition.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — owner message this session.
- Verified: `node --check` clean on all four files — command output this session.
- Verified: focused tests pass 35/35 — command output this session.
- Verified: `npm run check` green — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 found 1 style header-length issue — `.agents/reports/verification-findings.md` this session.
- Verified: change review round 2 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; owner waived Finnish walkthroughs for the remaining batches — use short plain-English summaries; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 20
- [x] `npm run check` green
- [x] change review
- [x] handoff with walkthrough
- [ ] commit + push

**Blockers**: None

**Files Modified**: core/checks/{files,lists,since,status}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-20-check-files-and-status.md
**Git Context**: `5c92442` refactor check probes (head)
**Cycle**: Started 2026-12-09 21:15; Finished -; Plan rounds 0 (Complexity 2, self-check); Change rounds 2; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 21:07] [nxd] [main] core style batch 19 — check probes and machine data

**Objective & Rationale**: owner request — continue the 23-batch zero-behavior cleanup of `core/`; Batch 19 covers the four check helper files `core/checks/machine.ts`, `core/checks/probes.ts`, `core/checks/ports.ts` and `core/checks/iptag.ts`.

**Implementation Plan Summary**:
- Plan: [core-style-batch-19-check-probes-and-machine-data.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-19-check-probes-and-machine-data.md) — owner pre-approved implementation; `check-plan.sh` prints `plan ok`.
- Tightens the four file headers keeping every fact. Spawned commands and arguments, parse rules, thresholds, port lists, failure values, error propagation and exported names stay unchanged.
- Marks Batch 19 as in progress in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Implemented the cleanup with no exported-name, probe-command/argument, parser input/output, threshold, port-list, failure-value, error or output change.
- Tightened the four file headers keeping every fact; all useful spec comments kept.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — owner message this session.
- Verified: `node --check` clean on all four files — command output this session.
- Verified: focused tests pass 63/63 — command output this session.
- Verified: `npm run check` green — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; owner waived Finnish walkthroughs for the remaining batches — use short plain-English summaries; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 19
- [x] `npm run check` green
- [x] change review
- [x] handoff with walkthrough
- [ ] commit + push

**Blockers**: None

**Files Modified**: core/checks/{machine,probes,ports,iptag}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-19-check-probes-and-machine-data.md
**Git Context**: `cab67b9` refactor check collectors (head)
**Cycle**: Started 2026-12-09 21:07; Finished -; Plan rounds 0 (Complexity 3, self-check); Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 20:50] [nxd] [main] core style batch 18 — check collectors

**Objective & Rationale**: owner request — continue the 23-batch zero-behavior cleanup of `core/`; Batch 18 covers the four check-collector files `core/checks/check.ts`, `core/checks/details.ts`, `core/checks/domain.ts` and `core/checks/profile.ts`.

**Implementation Plan Summary**:
- Plan: [core-style-batch-18-check-collectors.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-18-check-collectors.md) — owner pre-approved implementation; `check-plan.sh` prints `plan ok`.
- Tightens the four file headers keeping every fact; flattens the `upstream` value pick inside `getCheck` into `if`/`else` style. Collected fields, warn names and order, probe sequence, thresholds, output shapes, `NxdError` kinds/messages and exported names stay unchanged.
- Marks Batch 18 as in progress in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Implemented the cleanup with no exported-name, collected-field, warn-name/order, probe-sequence, threshold, output-shape, file-format or error change.
- Tightened the four file headers keeping every fact; rewrote the `upstream` pick as `if`/`else` on the same conditions with the same `unbound`/`fallback`/`none`/`unknown` outcomes and `null` fallbacks.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — owner message this session.
- Verified: `node --check` clean on all four files — command output this session.
- Verified: focused tests pass 80/80 — command output this session.
- Verified: `npm run check` green — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; owner waived Finnish walkthroughs for the remaining batches — use short plain-English summaries; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 18
- [x] `npm run check` green
- [x] change review
- [x] handoff with walkthrough
- [ ] commit + push

**Blockers**: None

**Files Modified**: core/checks/{check,details,domain,profile}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-18-check-collectors.md
**Git Context**: `765cf7f` refactor rate and usage data (head)
**Cycle**: Started 2026-12-09 20:50; Finished -; Plan rounds 0 (Complexity 3, self-check); Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 20:43] [nxd] [main] core style batch 17 — dnsdist rate and usage data

**Objective & Rationale**: owner request — continue the 23-batch zero-behavior cleanup of `core/`; Batch 17 covers the rate-limit and usage files `core/dnsdist/ratelimit.ts`, `core/dnsdist/stats.ts`, `core/dnsdist/usage.ts` and `core/system/status-stats.ts`.

**Implementation Plan Summary**:
- Plan: [core-style-batch-17-dnsdist-rate-and-usage-data.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-17-dnsdist-rate-and-usage-data.md) — owner pre-approved implementation; `check-plan.sh` prints `plan ok`.
- Tightens the file headers keeping every fact; flattens the `value` pick in `parseRateLimitEntries` and the `_all` line pick in `readTodayStatsTotals`; restyles the scoping comment and renames the short `v`/`acc`/`val` locals in `usage.ts`. Parsing, sums, retention, scoping, stats.json shape, error kinds and messages, return shapes and exported names stay unchanged.
- Marks Batch 17 as in progress in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Implemented the cleanup with no exported-name, parsing, aggregation, retention, scoping, stats.json, file-mode, error or output change.
- Tightened the four file headers keeping every fact; flattened the two nested-ternary spots into flat `if` steps with the same conditions and fallbacks; rewrote the scoping comment in contract style and renamed the scoped-limits locals to `entry`/`sum`.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — owner message this session.
- Verified: `node --check` clean on all four files — command output this session.
- Verified: focused tests pass 70/70 — command output this session.
- Verified: `npm run check` green — typecheck + lint + prettier + 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; owner waived Finnish walkthroughs for the remaining batches — use short plain-English summaries; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 17
- [x] `npm run check` green
- [x] change review
- [x] handoff with walkthrough
- [ ] commit + push

**Blockers**: None

**Files Modified**: core/dnsdist/{ratelimit,stats,usage}.ts, core/system/status-stats.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-17-dnsdist-rate-and-usage-data.md
**Git Context**: `77c6fcb` refactor dnsdist service operations (head)
**Cycle**: Started 2026-12-09 20:43; Finished -; Plan rounds 0 (Complexity 3, self-check); Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 20:34] [nxd] [main] core style batch 16 — dnsdist service operations

**Objective & Rationale**: owner request — continue the 23-batch zero-behavior cleanup of `core/`; Batch 16 covers the dnsdist service files `core/dnsdist/dnsdist.ts`, `core/dnsdist/certs.ts`, `core/dnsdist/debug.ts` and `core/dnsdist/limits.ts`.

**Implementation Plan Summary**:
- Plan: [core-style-batch-16-dnsdist-service-operations.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-16-dnsdist-service-operations.md) — owner pre-approved implementation; `check-plan.sh` prints `plan ok`.
- Tightens the file headers and contract comments in the four files keeping every fact; command argv, certificate verification order, transactions and audit lines, the RAM-log delete, the `_ip`-only restart, error kinds and messages, return shapes and exported names stay unchanged.
- Marks Batch 16 as in progress in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Implemented the cleanup with no exported-name, command-argv, certificate-verification, transaction, audit, rate-limit, debug, error or output change.
- Tightened headers and comments in `dnsdist.ts`, `certs.ts` and `debug.ts` keeping every fact; `limits.ts` header and comments were already tight — the only code reshape there is the `targetExists` ternary flattened into `if`/`else` with the same lookups and `?? false` fallback.

**Evidence**:
- Verified: owner pre-approved implementation and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — owner message this session.
- Verified: `node --check` clean on all four files — command output this session.
- Verified: focused tests pass 32/32 — command output this session.
- Verified: `npm run check` green — 803/803 tests — command output this session.
- Verified: change review round 1 found 1 low work-log status mismatch — `.agents/reports/verification-findings.md` this session.
- Verified: change review round 2 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; owner waived Finnish walkthroughs for the remaining batches — use short plain-English summaries; owner pre-approved commit and push.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 16
- [x] `npm run check` green
- [x] change review
- [x] handoff with walkthrough
- [ ] commit + push

**Blockers**: None

**Files Modified**: core/dnsdist/{dnsdist,certs,debug,limits}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-16-dnsdist-service-operations.md
**Git Context**: `66dac15` refactor profile access (head)
**Cycle**: Started 2026-12-09 20:34; Finished -; Plan rounds 0 (Complexity 3, self-check); Change rounds 2; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 20:26] [nxd] [main] core style batch 15 — profiles and profile access

**Objective & Rationale**: owner request — continue the 23-batch zero-behavior cleanup of `core/`; Batch 15 covers the profile files `core/profiles/lifecycle.ts`, `core/profiles/mobileconfig.ts`, `core/dnsdist/doh.ts` and `core/dnsdist/dot.ts`.

**Implementation Plan Summary**:
- Plan: [core-style-batch-15-profiles-and-profile-access.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-15-profiles-and-profile-access.md) — owner pre-approved implementation, commit and push; `check-plan.sh` prints `plan ok`.
- Tightens the file headers in `lifecycle.ts`, `doh.ts` and `dot.ts` keeping every fact; `mobileconfig.ts`'s header is already tight; no code reshape — exported names, stored rows, transactions, rollback region, probes, credentials, wire bytes, XML bytes, errors and output stay unchanged.
- Marks Batch 15 as in progress in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Implemented the cleanup with no exported-name, store, lifecycle, credential, probe, wire-format, mobileconfig-byte, error or output change.
- Tightened the `core/profiles/lifecycle.ts`, `core/dnsdist/doh.ts` and `core/dnsdist/dot.ts` file headers keeping every fact; the `core/profiles/mobileconfig.ts` header was already tight and stayed — no code reshape was needed.

**Evidence**:
- Verified: owner pre-approved implementation, commit, push and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output last session.
- Verified: `node --check` clean on the three changed files — command output this session.
- Verified: focused tests pass 61/61 — command output this session.
- Verified: `npm run check` green — 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; owner waived Finnish walkthroughs for the remaining batches — use short plain-English summaries.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 15
- [x] `npm run check` green
- [x] change review
- [x] handoff with walkthrough
- [ ] commit + push

**Blockers**: None

**Files Modified**: core/profiles/lifecycle.ts, core/dnsdist/{doh,dot}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-15-profiles-and-profile-access.md
**Git Context**: `0c5ff7c` refactor user records (head)
**Cycle**: Started 2026-12-09 20:26; Finished -; Plan rounds 0 (Complexity 3, self-check); Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 18:54] [nxd] [main] core style batch 14 — user records and lifecycle

**Objective & Rationale**: owner request — continue the 23-batch zero-behavior cleanup of `core/`; Batch 14 covers the user files `core/users/users.ts`, `core/users/lifecycle.ts`, `core/users/own-domains.ts` and `core/users/users-cdb.ts`.

**Implementation Plan Summary**:
- Plan: [core-style-batch-14-user-records-and-lifecycle.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-14-user-records-and-lifecycle.md) — owner pre-approved implementation, commit and push; `check-plan.sh` prints `plan ok`.
- Tightens the file headers in the four files, reflows one broken comment line in `own-domains.ts` and folds the duplicated `parsedQps` positive check inside `addUser` into one named value; exported names, stored rows, transactions, audit lines, quotas, the own-domain cap and merge rules, the users.cdb format, validation, errors and output stay unchanged.
- Marks Batch 14 as in progress in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Implemented the cleanup with no exported-name, store, lifecycle, validation, own-domain, cdb-format, error or output change.
- Tightened the file headers of all four `core/users/` files keeping every fact; reflowed the broken `OwnTargetSpec` comment line in `own-domains.ts`; folded the duplicated `parsedQps` positive check inside `addUser` into one `effectiveLimit` value with identical results.

**Evidence**:
- Verified: owner pre-approved implementation, commit, push and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: `node --check` clean on all four files — command output this session.
- Verified: focused tests pass 74/74 — command output this session.
- Verified: `npm run check` green — 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; every batch ends with a concise practical Finnish walkthrough keeping identifiers, paths and technical terms in English.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 14
- [x] `npm run check` green
- [x] change review
- [x] handoff with Finnish walkthrough
- [ ] commit + push

**Blockers**: None

**Files Modified**: core/users/{users,lifecycle,own-domains,users-cdb}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-14-user-records-and-lifecycle.md
**Git Context**: `2a112cf` refactor accounts and partners (head)
**Cycle**: Started 2026-12-09 18:54; Finished -; Plan rounds 0 (Complexity 3, self-check); Change rounds 1; Owner steps -/-

**Verification Status**: Not Verified
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 18:50] [nxd] [main] core style batch 13 — accounts and partners

**Objective & Rationale**: owner request — continue the 23-batch zero-behavior cleanup of `core/`; Batch 13 covers the account and partner files `core/accounts/accounts.ts`, `core/accounts/lifecycle.ts`, `core/partners/partners.ts` and `core/partners/lifecycle.ts`.

**Implementation Plan Summary**:
- Plan: [core-style-batch-13-accounts-and-partners.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-13-accounts-and-partners.md) — owner pre-approved implementation, commit and push; `check-plan.sh` prints `plan ok`.
- Tightens the file headers in the four files and flattens the one nested ternary inside `addAccount` (`contactTaken`) into `if`/`else` style; exported names, stored rows, transactions, audit lines, quotas, the contact invariant, validation, errors and output stay unchanged.
- Marks Batch 13 as in progress in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Implemented the cleanup with no exported-name, store, lifecycle, validation, quota, contact-invariant, partner-semantics, error or output change.
- Tightened the `core/accounts/accounts.ts`, `core/accounts/lifecycle.ts` and `core/partners/lifecycle.ts` file headers keeping every fact; flattened the nested ternary inside `addAccount` (`contactTaken`) into `if`/`else` with identical results. The `core/partners/partners.ts` header was already short and stayed.

**Evidence**:
- Verified: owner pre-approved implementation, commit, push and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: `node --check` clean on all four files — command output this session.
- Verified: focused tests pass 46/46 — command output this session.
- Verified: `npm run check` green — 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; every batch ends with a concise practical Finnish walkthrough keeping identifiers, paths and technical terms in English.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 13
- [x] `npm run check` green
- [x] change review
- [x] handoff with Finnish walkthrough
- [ ] commit + push

**Blockers**: None

**Files Modified**: core/accounts/{accounts,lifecycle}.ts, core/partners/lifecycle.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-13-accounts-and-partners.md
**Git Context**: `bed45ed` refactor network update jobs (head)
**Cycle**: Started 2026-12-09 18:50; Finished -; Plan rounds 0 (Complexity 3, self-check); Change rounds 1; Owner steps -/-

**Verification Status**: Not Verified
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 18:45] [nxd] [main] core style batch 12 — network update jobs

**Objective & Rationale**: owner request — continue the 23-batch zero-behavior cleanup of `core/`; Batch 12 covers the network update files `core/lists/fetch.ts`, `core/dnsdist/safesearch.ts`, `core/system/safesearch.ts` and `core/system/dyndns.ts`.

**Implementation Plan Summary**:
- Plan: [core-style-batch-12-network-update-jobs.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-12-network-update-jobs.md) — owner pre-approved implementation, commit and push; `check-plan.sh` prints `plan ok`.
- Tightens the file headers in the four files and flattens the one nested ternary inside `countListNames` into `if`/`else` style; exported names, URLs, redirects, timeouts, caps, guards, commands, SafeSearch targets, DynHost hostnames, log format, errors and output stay unchanged.
- Marks Batch 12 as in progress in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Implemented the cleanup with no exported-name, URL, redirect, timeout, cap, guard, command, SafeSearch-target, DynHost-hostname, log-format, error or output change.
- Tightened the `fetch.ts` file header and flattened the nested ternary inside `countListNames` into `if`/`else` with identical results; tightened the `dnsdist/safesearch.ts` and `system/safesearch.ts` headers; tightened the `dyndns.ts` header and normalized its lowercase helper comments keeping every fact.

**Evidence**:
- Verified: owner pre-approved implementation, commit, push and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: `node --check` clean on all four files — command output this session.
- Verified: focused tests pass 74/74 — command output this session.
- Verified: `npm run check` green — 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; every batch ends with a concise practical Finnish walkthrough keeping identifiers, paths and technical terms in English.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 12
- [x] `npm run check` green
- [x] change review
- [x] handoff with Finnish walkthrough
- [ ] commit + push

**Blockers**: None

**Files Modified**: core/lists/fetch.ts, core/dnsdist/safesearch.ts, core/system/{safesearch,dyndns}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-12-network-update-jobs.md
**Git Context**: `fd85631` refactor list rules and catalogs (head)
**Cycle**: Started 2026-12-09 18:45; Finished -; Plan rounds 0 (Complexity 3, self-check); Change rounds 1; Owner steps -/-

**Verification Status**: Not Verified
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 18:38] [nxd] [main] core style batch 11 — list rules and catalogs

**Objective & Rationale**: owner request — continue the 23-batch zero-behavior cleanup of `core/`; Batch 11 covers the list rule and catalog files `blocklist.ts`, `sources.ts`, `whitelist.ts` and `provenance.ts`.

**Implementation Plan Summary**:
- Plan: [core-style-batch-11-list-rules-and-catalogs.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-11-list-rules-and-catalogs.md) — owner pre-approved implementation, commit and push; `check-plan.sh` prints `plan ok`.
- Tightens the file headers in `blocklist.ts`, `sources.ts`, `whitelist.ts` and `provenance.ts`, and flattens the two nested ternaries inside `parseListLine` into guard-clause style; exported names, catalog content and order, parse semantics, emitted records, stats, hit order and errors stay unchanged.
- Marks Batch 11 as in progress in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Implemented the cleanup with no exported-name, catalog, ordering, parse, mask, stats, provenance, error or output change.
- Tightened the `blocklist.ts`, `sources.ts`, `whitelist.ts` file headers and the `buildListFileName` comment; flattened the two nested ternaries inside `parseListLine` into guard-clause/`if`-`else` shape with identical results; hoisted the empty-categories guard in `findListSourceHits` above the `hits` array. The `provenance.ts` header was already short and stayed.

**Evidence**:
- Verified: owner pre-approved implementation, commit, push and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: `node --check` clean on all four files — command output this session.
- Verified: focused tests pass 82/82 — command output this session.
- Verified: `npm run check` green — 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; every batch ends with a concise practical Finnish walkthrough keeping identifiers, paths and technical terms in English.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 11
- [x] `npm run check` green
- [x] change review
- [x] handoff with Finnish walkthrough
- [ ] commit + push

**Blockers**: None

**Files Modified**: core/lists/{blocklist,sources,whitelist,provenance}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-11-list-rules-and-catalogs.md
**Git Context**: `b8d7240` refactor cdb build and decisions (head)
**Cycle**: Started 2026-12-09 18:38; Finished -; Plan rounds 0 (Complexity 3, self-check); Change rounds 1; Owner steps -/-

**Verification Status**: Not Verified
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 18:32] [nxd] [main] core style batch 10 — cdb build and decisions

**Objective & Rationale**: owner request — continue the 23-batch zero-behavior cleanup of `core/`; Batch 10 covers the cdb build and decision files `write.ts`, `bundle.ts` and `decide.ts`.

**Implementation Plan Summary**:
- Plan: [core-style-batch-10-cdb-build-and-decisions.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-10-cdb-build-and-decisions.md) — owner pre-approved implementation, commit and push; `check-plan.sh` prints `plan ok`.
- Tightens the file headers and the stream-contract comment in `write.ts`, `bundle.ts` and `decide.ts`, converts the record-layout `entries.map` into a for-of accumulation, and computes the sorted member list once in `publishBundleLocked`; exported names, byte/key formats, bundle layout, ordering and errors stay unchanged.
- Marks Batch 10 as in progress in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Implemented the cleanup with no exported-name, byte/key-format, bundle-layout, ordering, error or output change.
- Tightened the `write.ts`, `bundle.ts` and `decide.ts` file headers and the `writeCdbImageStream` contract comment; converted the `buildCdbImage` record-layout `entries.map` into a for-of accumulation with identical record order, error points and position arithmetic; computed the sorted member list once (`memberNames`) in `publishBundleLocked` for the install loop and `manifestFiles`.

**Evidence**:
- Verified: owner pre-approved implementation, commit, push and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: `node --check` clean on all three files — command output this session.
- Verified: focused tests pass 138/138 — command output this session.
- Verified: `npm run check` green — 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; every batch ends with a concise practical Finnish walkthrough keeping identifiers, paths and technical terms in English.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 10
- [x] `npm run check` green
- [x] change review
- [x] handoff with Finnish walkthrough
- [ ] commit + push

**Blockers**: None

**Files Modified**: core/cdb/{write,bundle,decide}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-10-cdb-build-and-decisions.md
**Git Context**: `6426722` refactor cdb format files (head)
**Cycle**: Started 2026-12-09 18:32; Finished -; Plan rounds 0 (Complexity 3, self-check); Change rounds 1; Owner steps -/-

**Verification Status**: Not Verified
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 18:27] [nxd] [main] core style batch 9 — cdb format

**Objective & Rationale**: owner request — continue the 23-batch zero-behavior cleanup of `core/`; Batch 9 covers the cdb format files `names.ts`, `records.ts` and `read.ts`.

**Implementation Plan Summary**:
- Plan: [core-style-batch-9-cdb-format.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-9-cdb-format.md) — owner pre-approved implementation, commit and push; `check-plan.sh` prints `plan ok`.
- Tightens comments in `names.ts`, `records.ts` and `read.ts`, moves the layout comment in `records.ts` above the imports, and flattens the rule-sort comparator; exported names, byte/key formats, ordering and errors stay unchanged.
- Marks Batch 9 as in progress in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Implemented the cleanup with no exported-name, byte/key-format, ordering, error or output change.
- Tightened the `names.ts` and `read.ts` file headers, the `decodeDnsWireName` note and the `readCdbRecordCount` comment; moved the layout comment in `records.ts` above the imports; flattened the rule-sort comparator into flat if-returns with identical ordering.

**Evidence**:
- Verified: owner pre-approved implementation, commit, push and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: `node --check` clean on all three files — command output this session.
- Verified: focused tests pass 104/104 — command output this session.
- Verified: `npm run check` green — 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; every batch ends with a concise practical Finnish walkthrough keeping identifiers, paths and technical terms in English.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 9
- [x] `npm run check` green
- [x] change review
- [x] handoff with Finnish walkthrough
- [ ] commit + push

**Blockers**: None

**Files Modified**: core/cdb/{names,records,read}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-9-cdb-format.md
**Git Context**: `986c2cf` refactor store policy tables (head)
**Cycle**: Started 2026-12-09 18:27; Finished -; Plan rounds 0 (Complexity 3, self-check); Change rounds 1; Owner steps -/-

**Verification Status**: Not Verified
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 18:20] [nxd] [main] core style batch 8 — store policy tables

**Objective & Rationale**: owner request — continue the 23-batch zero-behavior cleanup of `core/`; Batch 8 covers the debug_expiries, limits and own_domains store table files.

**Implementation Plan Summary**:
- Plan: [core-style-batch-8-store-policy-tables.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-8-store-policy-tables.md) — owner pre-approved implementation, commit and push; `check-plan.sh` prints `plan ok`.
- Cleans comments and internal-only names in `tables/debug.ts`, `tables/limits.ts` and `tables/own-domains.ts`; exported names, schemas, SQL strings, row shapes, ordering and errors stay unchanged.
- Marks Batch 8 as in progress in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Implemented the cleanup with no exported-name, schema, SQL, row-shape, ordering, error or output change.
- Renamed internal-only `nowSec` → `nowEpochSec` in `deleteDebugRows`; tightened the `deleteDebugRows` comment, the `limits.ts` header and the `own-domains.ts` header.

**Evidence**:
- Verified: owner pre-approved implementation, commit, push and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: focused tests pass 137/137 — command output this session.
- Verified: `npm run check` green — typecheck, eslint, prettier, 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; every batch ends with a concise practical Finnish walkthrough keeping identifiers, paths and technical terms in English.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 8
- [x] `npm run check` green
- [x] change review
- [x] handoff with Finnish walkthrough
- [ ] commit + push

**Blockers**: None

**Files Modified**: core/store/tables/{debug,limits,own-domains}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-8-store-policy-tables.md
**Git Context**: `4fc2513` refactor store identity tables (head)
**Cycle**: Started 2026-12-09 18:20; Finished -; Plan rounds 0 (Complexity 3, self-check); Change rounds 1; Owner steps -/-

**Verification Status**: Not Verified
**Pushed**: No
**Deployed**: No

## [2026-12-09 18:12] [nxd] [main] core style batch 7 — store identity tables

**Objective & Rationale**: owner request — continue the 23-batch zero-behavior cleanup of `core/`; Batch 7 covers the accounts, users+profiles and partners store table files.

**Implementation Plan Summary**:
- Plan: [core-style-batch-7-store-identity-tables.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-7-store-identity-tables.md) — owner pre-approved implementation, commit and push; `check-plan.sh` prints `plan ok`.
- Cleans comments and internal-only names in `tables/accounts.ts`, `tables/users.ts` and `tables/partners.ts`; exported names, schemas, SQL strings, row shapes, ordering and errors stay unchanged.
- Marks Batch 7 as in progress in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Implemented the cleanup with no exported-name, schema, SQL, row-shape, ordering, error or output change.
- Renamed internal-only `stmt`/`where` in `listProfileRows`; merged the duplicated UPDATE-helper comment in `accounts.ts`; tightened the `users.ts` header and the `updateProfileCredentialField` check comment.

**Evidence**:
- Verified: owner pre-approved implementation, commit, push and the batch series — owner message this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: focused tests pass 81/81 — command output this session.
- Verified: `npm run check` green — typecheck, eslint, prettier, 803/803 tests — command output this session.
- Verified: change review round 1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; every batch ends with a concise practical Finnish walkthrough keeping identifiers, paths and technical terms in English.

**Current Status / TODOs**:
- [x] plan approval
- [x] implement Batch 7
- [x] `npm run check` green
- [x] change review
- [x] handoff with Finnish walkthrough
- [ ] commit + push

**Blockers**: None

**Files Modified**: core/store/tables/{accounts,users}.ts, docs/plans/roadmap.md, docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-7-store-identity-tables.md
**Git Context**: `0928346` finalize core style batches (head)
**Cycle**: Started 2026-12-09 18:12; Finished -; Plan rounds 0 (Complexity 3, self-check); Change rounds 1; Owner steps -/-

**Verification Status**: Not Verified
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 15:52] [nxd] [main] core style batch 2 — command runtime

**Objective & Rationale**: owner request — continue the 23-batch zero-behavior cleanup of `core/`; Batch 2 covers the command runtime files.

**Implementation Plan Summary**:
- Plan: [core-style-batch-2-command-runtime.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-2-command-runtime.md) — owner approved; `check-plan.sh` prints `plan ok`.
- Cleans comments and internal-only names in `cli.ts`, `context.ts` and `config.ts`; exported behavior, paths, types and file formats stay unchanged.
- Marks Batch 2 as in progress in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Three read-only surveys mapped consumers, tests and docs; the parent read the target files, focused tests, KI sections and representative consumers.
- Implemented the cleanup with no exported-name, path, output, wire, store or deploy-format change.
- `confirm`, `confirmOrCancel`, `isMainModule`, `runMain`, `runEntry`, `caddyEnvironment` and `serverContext` keep the same contracts.

**Evidence**:
- Verified: owner approved the plan this session.
- Verified: focused runtime/deploy tests pass 78/78 — command output this session.
- Verified: `npm run check` green — typecheck, eslint, prettier, 803/803 tests — command output this session.
- Verified: change review #1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; every batch ends with a concise practical Finnish walkthrough keeping identifiers, paths and technical terms in English; do not overwrite the older unrelated work-log edits.

**Current Status / TODOs**:
- [x] survey + plan approval
- [x] implement Batch 2
- [x] `npm run check` green
- [x] change review
- [ ] handoff with Finnish walkthrough
- [ ] owner approves commit + push

**Blockers**: None

**Files Modified**: core/runtime/{cli,context,config}.ts, docs/plans/roadmap.md, docs/work-log.md, .agents/plans/core-style-batch-2-command-runtime.md, .agents/reports/verification-findings.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-2-command-runtime.md
**Git Context**: `4e59d60` start core style batch series (head)
**Cycle**: Started 2026-12-09 15:12; Finished -; Plan rounds 0 (Complexity 3, self-check); Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-09 15:07] [nxd] [main] core style batch 1 — runtime base

**Objective & Rationale**: owner request — start a 23-batch zero-behavior cleanup of `core/`; Batch 1 covers the four runtime base files.

**Implementation Plan Summary**:
- Plan: [core-style-batch-1-runtime-basics.md](file:///Users/markus/nxd/.agents/plans/core-style-batch-1-runtime-basics.md) — owner approved; `check-plan.sh` prints `plan ok`.
- Removes noisy comments from `node.ts`, `errors.ts` and `bin.ts`; shortens the `signals.ts` spec and makes its signal table explicit.
- Records the 23-batch order and the Finnish-walkthrough series rule in `docs/plans/roadmap.md`.

**Walkthrough Summary**:
- Batch map verified: 23 batches cover all 83 `core/**/*.ts` files exactly once.
- Implemented Batch 1 with no exported-name, path, output, wire, store or deploy-format change.
- `trapSignals` keeps the same signal set, registration order, exit codes, async cleanup handling, second-signal behavior and unhook behavior.

**Evidence**:
- Verified: owner approved the plan this session.
- Verified: focused runtime tests pass 8/8 — command output this session.
- Verified: `npm run check` green — typecheck, eslint, prettier, 803/803 tests — command output this session.
- Verified: change review #1 no findings — `.agents/reports/verification-findings.md` this session.

**Execution Rules**: zero behavior change; every batch ends with a concise practical Finnish walkthrough keeping identifiers, paths and technical terms in English.

**Current Status / TODOs**:
- [x] survey + batch map + plan approval
- [x] implement Batch 1
- [x] `npm run check` green
- [x] change review
- [ ] handoff with Finnish walkthrough
- [ ] owner approves commit + push

**Blockers**: None

**Files Modified**: core/runtime/{bin,errors,node,signals}.ts, docs/plans/roadmap.md, docs/work-log.md, .agents/plans/core-style-batch-1-runtime-basics.md, .agents/reports/verification-findings.md
**Plan**: /Users/markus/nxd/.agents/plans/core-style-batch-1-runtime-basics.md
**Git Context**: `cd3d9a2` fix api-ctl validation errors returning 500 (head)
**Cycle**: Started 2026-12-09 14:56; Finished -; Plan rounds 0 (Complexity 3, self-check); Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-08 14:43] [nxd] [main] remove scam scanner

**Objective & Rationale**: owner request — remove the private scam scanner totally; it costs Devin API money per scan and is not needed now.

**Implementation Plan Summary**:
- Plan: [remove-scam-scanner.md](file:///Users/markus/nxd/.agents/plans/remove-scam-scanner.md) — owner said start when checks pass; plan review round 1 fixed 2 low findings, round 2 clean.
- Deletes `core/scamwatch/` (9 modules), `core/lists/{entries,host}.ts`, six `commands/checks/scan-*` files, ten scan test files; edits check/check-all output, store schema (`scan_entries` table + legacy migration), blocklist merge, jobs/command-list/restore, context fields, `server/links` + `server/cron/nxd`, KI docs, README, roadmap item 6, features.md, Finnish manual.
- `scan_entries` table stays as dead data in existing `data.sqlite` (no DROP migration); `/var/lib/nxd-scan/` + `/etc/devin-api.env` stay on the server (optional owner delete).

**Walkthrough Summary**:
- Surveyed via three scouts (docs inventory, test inventory, runtime survey) + parent reads of every coupling point.
- Finnish owner docs already updated by a worker chunk; code/test/KI edits in progress.

**Evidence**:
- Verified: plan approved to proceed — owner message "start implementation when all is checked and ok" this session.
- Verified: `check-plan.sh` prints `plan ok` — command output this session.
- Verified: plan review round 2 no findings — `.agents/reports/plan-review-remove-scam-scanner.md`.

**Execution Rules**:
- Follow the plan file; Finnish owner docs per conventions.md + finnish-style.

**Current Status / TODOs**:
- [x] survey + plan + plan review
- [ ] implement removal (code, tests, server config, KI docs)
- [ ] `npm run check` green
- [ ] change review + handoff
- [ ] owner deploy verification on mini

**Blockers**: None

**Files Modified**: docs/manual/{01-manual,02-reference,03-troubleshooting,05-recovery}.md (worker chunk), docs/work-log.md
**Plan**: /Users/markus/nxd/.agents/plans/remove-scam-scanner.md
**Git Context**: `aa1611e` clarify scamwatch helper names (head)
**Cycle**: Started 2026-12-08 14:30; Finished -; Plan rounds 2; Change rounds -; Owner steps -/-

**Verification Status**: Not Verified
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-03 10:01] [nxd] [main] api account-route tests

**Objective & Rationale**: cover the two new account endpoints (`getAccountUsers`, `getAccountUser`) and the api-ctl `getUser`/`getUsers` actions with tests; fix the stale `getAccountById` name in `ctl.test.ts` that breaks typecheck; then an independent change review of the owner's route commits.

**Implementation Plan Summary**:
- Plan: [api-route-tests.md](file:///Users/markus/nxd/.agents/plans/api-route-tests.md) — approved by owner 2026-12-03 (Medium); deviated once: the runner seam was built then reverted on the owner's call.
- Route tests gain the missing userName pattern rejections; api-ctl tests gain `getUser`/`getUsers` cases; `ctl.test.ts` stale action name fixed.
- `docs/ki/conventions.md` gained a rule: no test seams in `api/` code (owner request).

**Walkthrough Summary**:
- First built an optional `runner` register opt so route tests could fake the `ctl()` sudo spawn; the owner rejected test code in production files — reverted `accountRoutes.ts` fully, kept only schema-rejection route tests.
- `accountRoutes.test.ts` gained 2 userName pattern tests (valid accountId, invalid userName → 400).
- `api-ctl.test.ts` gained 6 tests for `getUser`/`getUsers`; `ctl.test.ts` stale `getAccountById` renamed to `getAccount` (was breaking typecheck).
- `npm run check` green after the revert: typecheck, lint, prettier, 854 tests.

**Evidence**:
- Verified: plan approved — owner answer this session.
- Verified: `tsc --noEmit` failed on `tests/api/server/ctl.test.ts` before the fix — command output this session.
- Verified: focused route/ctl/api-ctl tests 27/27 pass; `npm run check` green — command output this session.

**Execution Rules**:
- Follow the plan file; change review before HANDOFF.

**Current Status / TODOs**:
- [x] implement plan
- [x] `npm run check` green
- [x] change review — 3 findings (1 high, 1 medium, 1 low), owner fixes them
- [ ] owner fixes review findings, then commit

**Blockers**: None

**Files Modified**: tests/api/routes/accountRoutes.test.ts, tests/api/server/ctl.test.ts, tests/commands/api/api-ctl.test.ts, docs/ki/conventions.md, docs/work-log.md
**Plan**: .agents/plans/api-route-tests.md
**Git Context**: `dcd7532` rename account routes (head)
**Cycle**: Started 2026-12-03 10:01; Finished -; Plan rounds 0 (skipped — Medium); Change rounds 1; Owner steps -/-

**Verification Status**: Verified - Issues Found
**Pushed**: N/A
**Deployed**: Not needed
**Status**: In progress

## [2026-11-28 21:10] [nxd] [main] scam entries with expiry (roadmap 6d task 1 of 2)

**Objective & Rationale**: roadmap item 6d — auto-publish validated scam scans and expire them. Owner approved a two-task split 2026-11-28: task 1 (this) = `scam_entries` store table → blocklist threat records + expiry sweep + `scam-entries` list/add/remove commands; task 2 = auto-publish on `candidate` verdicts + revalidation rescan + check/scan-queue visibility. Expiry 7 days; manual `scan-domain` candidates also auto-publish (task 2); no public scanner.

**Implementation Plan Summary**:
- Plan `.agents/plans/scam-entries.md` — approved by owner 2026-11-28.
- New `scam_entries` table in `STORE_SCHEMA`; `blocklistEntries` emits active unexpired rows as threat-category below-records; `scam-entries` command (list/add/remove, add guards official+whitelisted); `scan-worker` sweeps expired rows every minute; `restore.ts` STORE_TABLES + command-list + server/links + docs.

**Walkthrough Summary**:
- Implemented in self + 3 worker chunks (tests, KI docs, Finnish owner docs): `scam_entries` schema + helpers in db.ts, `nowMs` param + threat-record merge in blocklist.ts, new `core/scamwatch/entries.ts` (list/add/remove/sweep), new `scam-entries` command, scan-worker sweep call, command-list/links/restore wiring.
- Review round 1 found a duplicated whitelist-match predicate — fixed by moving `sameOrBelow` to `core/pure/validate.ts` and adding shared `whitelistHit` in `core/lists/whitelist.ts` (used by scanPrecheck + scamEntryAdd); plus one Finnish wording fix (`expired` state name). Round 2: no findings.
- Plan deviations recorded in the plan file: command-list golden test + exec bit needed (not in plan's file list); minor helper/return-shape choices within plan latitude.

**Evidence**:
- Verified: `npm run check` green — typecheck + lint + prettier + 777 tests, 0 failures — command output this session (run twice, after review fixes too).
- Verified: change review round 2 clean — `Change review #2: no findings`; report `.agents/reports/verification-findings.md`.
- Verified: plan approved — owner "y" this session.
- Unverified: live block/expiry behavior on mini — owner runs the plan's Manual Verification after push (deploy → file-check accept → check → dig/add/list/remove on example.com).

**Execution Rules**:
- Follow the plan file; owner docs (manual) in Finnish per conventions.md.

**Current Status / TODOs**:
- [x] implement plan steps 1–11
- [x] npm run check green
- [x] change review (code-reviewer)
- [ ] owner manual verification after push (deploy → file-check accept → check → dig/add/list/remove on example.com)

**Blockers**: None

**Files Modified**: core/store/db.ts, core/lists/blocklist.ts, core/lists/whitelist.ts, core/pure/validate.ts, core/store/publish.ts, core/scamwatch/{entries,intake,verdicts}.ts, commands/checks/{scam-entries,scan-worker}.ts, core/system/{command-list,restore}.ts, server/links, tests (db/blocklist/command-list/entries/command), docs/ki (conventions, 01-shared-core, 02-profiles-and-filtering, 04, 05, 06), docs/manual (01, 02), docs/plans/roadmap.md
**Plan**: .agents/plans/scam-entries.md
**Git Context**: 2f2f8ae update readme test count and scan status
**Cycle**: Started 2026-11-28 20:47; Finished -; Plan rounds 2; Change rounds 2; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

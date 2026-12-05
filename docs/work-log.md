## [2026-12-05 13:04] [nxd] [main] client inventory (roadmap 12 stage 4)

**Objective & Rationale**: stage 4 of the post-quantum migration — list every DoH/DoT client and device, record OS/version, TLS 1.3 and X25519MLKEM768 support in a compatibility matrix; no enforcement before this is complete.

**Implementation Plan Summary**:
- Plan: [client-inventory.md](file:///Users/markus/nxd/.agents/plans/client-inventory.md) — approved by owner 2026-12-05, not started (Planned, complexity 3/10; independent plan review skipped).
- New `docs/plans/client-inventory.md`: OS support table from vendor docs, per-device matrix, notes; roadmap stage-4 line marked done. No code or server change.
- Owner supplies profile→device→OS mapping; agent cross-checks with `show-users` + `usage 30`.

**Walkthrough Summary**:
- Owner pasted `show-users` + `usage 30` + TLS library versions and the device list; agent wrote `docs/plans/client-inventory.md` (OS support table from vendor docs, per-device matrix, notes on public/plain-DNS clients, server versions).
- Every active client device is iOS/macOS 27.x → vendor-documented TLS 1.3 + X25519MLKEM768; `nxd/public` demo clients marked not enumerable (stage-6 decision); Android Private DNS support stays "unverified" (none in use).
- Roadmap stage-4 line marked done in the same change; review round 1 found 2 low wording issues (cross-check overclaim, unqualified support claim) — fixed, round 2 clean.

**Evidence**:
- Verified: profile list + activity counts (`show-users`, `usage 30`) — owner-pasted output this session.
- Verified: server versions OpenSSL 3.5.10 / Caddy 2.11.9 / dnsdist 2.1.4 — owner-pasted output this session.
- Verified: device list — owner-supplied this session (iPhone 13 Mini iOS 27.2.1, MacBook Pro M2 macOS 27.2.1, iPhone 16 Pro iOS 27.2.1; ilse/t3st skipped).
- Verified: OS support minimums (iOS/macOS 26, Chrome 131, Firefox 132, OpenSSL 3.5) — official vendor docs via scout research this session.
- Verified: change review 2 rounds (2 low findings fixed, clean) — `.agents/reports/review-client-inventory.md`.
- Unverified: Android Private DNS X25519MLKEM768 support — no public confirmation; live check needed before stage 6 if an Android client appears.

**Execution Rules**:
- None beyond repo conventions.

**Current Status / TODOs**:
- [x] plan approved
- [x] collect inventory input from owner (show-users, usage, server TLS versions, device list)
- [x] write `docs/plans/client-inventory.md` + roadmap mark
- [x] docs review — 2 rounds, clean
- [ ] commit + push
- [ ] owner confirms the inventory file after push

**Blockers**: None

**Files Modified**: docs/plans/client-inventory.md (new), docs/plans/roadmap.md, docs/work-log.md
**Plan**: .agents/plans/client-inventory.md
**Git Context**: no commits yet this task
**Cycle**: Started 2026-12-05 13:04; Finished -; Plan rounds -; Change rounds 2; Owner steps 1/2 (input collected)
**Verification Status**: Reviewed (docs) - no open findings
**Pushed**: No
**Deployed**: Not needed
**Status**: In progress

## [2026-12-05 12:38] [nxd] [main] P-384 certificates (roadmap 12 stage 3)

**Objective & Rationale**: stage 3 of the post-quantum migration — move the Let's Encrypt certs (apex + wildcard) from ECDSA P-256 to P-384 via Caddy `key_type p384`, re-issue, sync into dnsdist, re-sign profiles. Interim classical hardening.

**Implementation Plan Summary**:
- Plan: [p384-certificates.md](file:///Users/markus/nxd/.agents/plans/p384-certificates.md) — approved by owner 2026-12-04 (Planned, complexity 4/10; owner chose forced re-issue over waiting for natural renewal).
- One Caddyfile line + delete stored certs + restart → P-384 certs; `sync-dnsdist-cert` + `update-all-profiles` finish the switch.
- Deviation found live: ufw blocked caddy's outbound DNS — the DNS-01 propagation check queries authoritative nameservers directly, so the wildcard could never renew. Fix: `caddy` UDP+TCP 53 egress in `before.rules`/`before6.rules`.

**Walkthrough Summary**:
- `key_type p384` added to Caddyfile global options; forced re-issue — the apex cert issued P-384 at once, the wildcard stalled on the propagation check (authoritative-NS query hit the caddy egress REJECT; retry loop + LE-staging failsafe in the log is normal certmagic behavior).
- Owner approved the firewall fix; `caddy` UDP+TCP 53 egress added to both rules files; the next retry issued the wildcard P-384.
- `sync-dnsdist-cert` copied the pair and restarted dnsdist; `update-all-profiles` re-signed all 10 profiles; `file-check accept` + `check` clean (the `caddy-out` warn is the old blocked attempts inside the 24h window — self-clearing).
- Docs: KI `01`/`03` egress + cert key type; manual `01`/`02`/`03`/`04`/`06` P-256→P-384 + egress lines; roadmap stage-1 and stage-3 marks.

**Evidence**:
- Verified: `key_type` does not re-issue stored certs; delete + restart forces re-issue — Caddy maintainer/docs via scout this session.
- Verified: both certs `ecdsa-with-SHA384` + `Public-Key: (384 bit)` — owner-pasted openssl output this session.
- Verified: `dnsdist certificate synced and dnsdist restarted`; 10 profiles re-signed; `check` clean — owner-pasted output this session.
- Verified: `deployed d07eb99` — owner-pasted deploy output this session.
- Verified: owner device test — profile installs, signature verified, queries work — owner confirmation this session.
- Verified: plan review 2 rounds (2 low findings fixed), change review 3 rounds (1 low finding fixed, clean) — reports this session.

**Execution Rules**:
- None beyond repo conventions.

**Current Status / TODOs**:
- [x] plan approved
- [x] implement Caddyfile + docs; commit `aff3616`
- [x] ufw egress fix + docs; commit `d07eb99`
- [x] owner verification steps 1–7 on mini — all passed

**Blockers**: None

**Files Modified**: server/caddy/Caddyfile, server/ufw/before.rules, server/ufw/before6.rules, docs/ki/server/01-architecture-and-flow.md, docs/ki/server/03-security-and-networking.md, docs/manual/01-manual.md, docs/manual/02-reference.md, docs/manual/03-troubleshooting.md, docs/manual/04-incident.md, docs/manual/06-technologies.md, docs/plans/roadmap.md, docs/work-log.md
**Plan**: .agents/plans/p384-certificates.md
**Git Context**: `aff3616` move tls certificates to ecdsa p-384, `d07eb99` allow caddy outbound dns for the acme propagation check (both pushed; `origin/main` == HEAD)
**Cycle**: Started 2026-12-04 20:36; Finished 2026-12-05 12:38; Plan rounds 2; Change rounds 3; Owner steps 7/7

**Verification Status**: Verified - No Issues
**Pushed**: Yes (`d07eb99`)
**Deployed**: Yes (`d07eb99` — owner-pasted `deployed d07eb99`)
**Status**: Done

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

## [2026-11-29 23:32] [nxd] [main] scan cloak probe + wider threat signals (plan approved, not started)

**Objective & Rationale**: Finnish scam pages cloak content — they show the scam only to Finnish mobile visitors and a blank/403 page to foreign datacenter IPs. The scan pipeline's only page view is the paid Devin cloud browser (foreign IP, desktop UA) and the free precheck is DNS-only, so a cloaked scam can be reported `legitimate` and silently dropped. Owner approved a plan for a local Finnish-IP probe plus wider threat signals (scareware, software pushes, generic phishing) on 2026-11-29.

**Implementation Plan Summary**:
- Plan `.agents/plans/scan-cloak-probe.md` — approved by owner 2026-11-29.
- New `core/scamwatch/probe.ts`: before each paid scan, mini fetches the homepage twice (Finnish iPhone UA + desktop UA) over `node:https` with per-hop public-IP validation and a pinned `lookup` (`agent: false`, no keep-alive); evidence + ~2000-char excerpt go into the Devin prompt, the scan artifact JSON and `probe:` lines in the review file.
- `pushes_software` added to the Devin structured output + prompt (scareware/fake warnings, install/download pushes, generic phishing); verdict rule stays conservative — it can only turn `legitimate` into `review`, never auto-block.
- Shared `core/runtime/http.ts` (`readBodyCapped` + `stripHtmlTags`) replaces the private copies in `lists/fetch.ts` and `scamwatch/discovery.ts`.

**Walkthrough Summary**:
- Verified the gap in code: `scanPrecheck` (`core/scamwatch/intake.ts`) is whitelist/blocklist/official/NXDOMAIN only — no HTTP; `scanDomainAttempt` (`core/scamwatch/scanner.ts`) sends the domain to a Devin cloud session; `evaluateScanOutput` (`core/scamwatch/verdicts.ts`) rejects `legitimate` outcomes with no review.
- Options presented: prompt-only fix, local probe on mini (chosen — mini is a Finnish home server, no paid proxy needed), paid Finnish proxy (rejected as unnecessary).
- Plan review ran 4 rounds (full-review): 8 + 6 + 1 findings fixed, final round clean. Key fixes: SSRF guard (public-IP check + pinned connect per hop), keep-alive bypass (`agent: false`), IANA-derived IP table, `scanText` sanitization of probe strings, non-2xx kept as evidence, all test fixtures/fakes listed, deterministic manual verification.
- Reports: `.agents/reports/plan-review-scan-cloak-probe{,-r2,-r3}.md` + delta files.

**Evidence**:
- Verified: plan approved — owner "approved. save progress, do not continue yet." this session.
- Verified: plan review round 4 clean — `Plan review #4: no findings`; reports in `.agents/reports/`.
- Verified: `check-plan.sh` prints `plan ok` on the current plan file — command output this session.
- Unverified: implementation not started; `isPublicIp` IANA table, probe behavior and the new verdict rule are plan text only.

**Execution Rules**:
- Follow the plan file; owner docs (manual) in Finnish per conventions.md; change review before HANDOFF.

**Current Status / TODOs**:
- [x] plan written, reviewed (4 rounds), approved by owner
- [ ] implement plan steps 1–9 (probe.ts, http.ts, scanner/verdicts/context changes, tests, docs, roadmap line)
- [ ] `npm run check` green
- [ ] change review
- [ ] owner manual verification after push (deploy → file-check accept → check → scan-domain → scan-reports)

**Blockers**: None — note: owner has an uncommitted edit in `core/scamwatch/verdicts.ts` (adds `apple`/`microsoft` to `SCAM_BRANDS`); implementation builds on it, do not revert.

**Files Modified**: none (plan + review reports live in git-ignored `.agents/`)
**Plan**: .agents/plans/scan-cloak-probe.md
**Git Context**: f1d32b4 finalize api system check route (HEAD, pushed); uncommitted owner edit in core/scamwatch/verdicts.ts
**Cycle**: Started -; Finished -; Plan rounds 4; Change rounds -; Owner steps -/-

**Verification Status**: Not Verified
**Pushed**: No
**Deployed**: No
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

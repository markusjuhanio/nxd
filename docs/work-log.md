## [2026-12-06 08:36] [nxd] [main] public scam-report form → built, verified, reverted

**Objective & Rationale**: a public form on the website sending a reported scam/threat domain into the scan queue (GDPR-aware, anti-abuse limits). Owner decided mid-verification that the form is not needed: "revert all". Full arc in one entry since the feature commits and their revert are all in history.

**Implementation Plan Summary**:
- Plan: [report-form.md](file:///Users/markus/nxd/.agents/plans/report-form.md) — approved 2026-12-05 (complexity 7/10, plan review 3 rounds clean).
- Shipped as `4461de9` + `f901088` (button alignment fix): public `POST /api/report` (first internet-facing api route; Caddy proxies only that path on `{$ROOT_DOMAIN}`), in-memory rate limits (per-IP 10/h, global 200/day), honeypot + ~3 s time-trap, `api-ctl submitScan` → five public statuses, EN+FI form + privacy text, KI + Finnish docs, tests.
- Reverted as `60ad88c` (`git revert` of both commits — tree byte-identical to `61ab818`, verified by empty `git diff 61ab818`). Code remains in history if the feature returns.

**Walkthrough Summary**:
- Implementation ran in parallel chunks (self: api/route/Caddy/api-ctl; delegates: template, tests, docs); `npm run check` green (927 tests).
- Change reviews: feature round 1 found 4 issues (1 medium — a route test could have reached real `ctl()`/sudo on the server; fixed by dropping it), round 2 clean; button-alignment fix and the revert each reviewed clean.
- Deployed `4461de9` on mini; owner verified live: form answers, `example.com` report landed with source `web` and scanned legitimate (nothing blocked), rate limit returned `429`, GET probes refused, `deploy status` in sync.
- Owner then asked to revert everything; revert committed `60ad88c` and pushed; revert review clean (no leftover references).

**Evidence**:
- Verified: deploy + owner live checks — owner-pasted `scan-queue` (example.com · web · legitimate · rejected), form answer on nxd.fi, rate-limit `429`s, `deploy status` repo=deployed=`4461de9`.
- Verified: revert tree-identical to `61ab818` — `git diff 61ab818` empty, command output this session.
- Verified: `npm run check` green pre-revert; revert restores a previously-green tree.
- Verified: revert change review no findings — `.agents/reports/verification-findings.md`.
- Unverified: live site after the revert deploys (owner step below).

**Execution Rules**:
- Owner docs in Finnish per conventions.md; change review before HANDOFF.

**Current Status / TODOs**:
- [x] plan, implementation, checks, reviews, deploy, owner verification
- [x] owner decision: revert all → `60ad88c` pushed
- [ ] owner: `deploy` + `build-public-page` on mini, confirm form/endpoint gone (`deploy status` → `60ad88c`)
- [ ] finalize: work-log close + roadmap note for parked report-a-domain item ("built, verified, reverted — code in `4461de9`/`f901088`")

**Blockers**: None

**Files Modified**: docs/work-log.md (this entry); all feature files reverted by `60ad88c`
**Plan**: .agents/plans/report-form.md
**Git Context**: HEAD `60ad88c` revert public scam report form (pushed, in sync with origin)
**Cycle**: Started 2026-12-05 21:38; Finished -; Plan rounds 3; Change rounds 4 (feature 2, alignment 1, revert 1); Owner steps 4/5

**Verification Status**: Verified - No Issues
**Pushed**: Yes (60ad88c)
**Deployed**: No — `60ad88c` not yet deployed on mini (deployed version is still `4461de9` with the form live until owner deploys)
**Status**: In progress

## [2026-12-05 21:28] [nxd] [main] dependency audit warning fix

**Objective & Rationale**: remove the npm audit warnings by updating locked development dependency versions without changing service code.

**Implementation Plan Summary**:
- Plan: [dependency-warning-fix.md](file:///Users/markus/nxd/.agents/plans/dependency-warning-fix.md) — approved by owner 2026-12-05 (Planned, complexity 2/10).
- Update only `package-lock.json`; `fastify` and application code stay unchanged.
- Verify locally with audit, production audit and the full check; after push the owner deploys on `mini`.

**Walkthrough Summary**:
- Cloud sandbox check showed 10 audit warnings before the fix and 0 after `npm audit fix`.
- Cloud sandbox check after the fix passed typecheck, lint, Prettier and 907/907 tests; only `package-lock.json` changed there.
- Local `npm audit fix` changed only `package-lock.json`; local audits now show 0 warnings and the full check passes 907/907 tests.
- Independent change review round 1 found no issues.
- Commit `05fdb5c` was pushed; the owner deploy, baseline accept, service check and deploy-status confirmation all passed on `mini`.

**Evidence**:
- Verified: plan approved — owner answer `Approve` this session.
- Verified: cloud `npm audit fix` result `found 0 vulnerabilities` — command output this session.
- Verified: cloud `npm run check` passed 907/907 tests — command output this session.
- Verified: local `npm audit` and `npm audit --production` both print `found 0 vulnerabilities` — command output this session.
- Verified: local `npm run check` passed typecheck, lint, Prettier and 907/907 tests — command output this session.
- Verified: independent change review round 1 reports no findings — `.agents/reports/verification-findings.md` read this session.
- Verified: owner server steps passed — deploy, file-check accept, check and deploy-status confirmation this session.

**Execution Rules**: do not edit application code; stop and report if anything except `package-lock.json` changes; no server commands from the Mac.

**Current Status / TODOs**:
- [x] check the warnings and fix in a cloud copy
- [x] plan approved
- [x] apply the dependency update locally
- [x] local checks + independent change review
- [x] owner commit decision
- [x] after push: deploy, file-check accept, check

**Blockers**: None

**Files Modified**: package-lock.json, docs/work-log.md, docs/work-log-archive/2026-12.md
**Plan**: [dependency-warning-fix.md](file:///Users/markus/nxd/.agents/plans/dependency-warning-fix.md)
**Git Context**: 05fdb5c update vulnerable development dependencies
**Cycle**: Started 2026-12-05 21:15; Finished 2026-12-05 21:28; Plan rounds 0 (skipped — Complexity 1-3); Change rounds 1; Owner steps 3/3

**Verification Status**: Verified - No Issues
**Pushed**: Yes (05fdb5c)
**Deployed**: Yes (05fdb5c)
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

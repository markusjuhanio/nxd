## [2026-12-05 14:20] [nxd] [main] hybrid-only key exchange on :443 (roadmap 12 stage 6a)

**Objective & Rationale**: stage 6a of the post-quantum migration — restrict TLS key exchange on Caddy's `:443` to X25519MLKEM768; stage-4 inventory proved all known clients support it and the owner confirmed the service is home-use only.

**Implementation Plan Summary**:
- Plan: [hybrid-curves-443.md](file:///Users/markus/nxd/.agents/plans/hybrid-curves-443.md) — approved by owner 2026-12-05 (Planned, complexity 3/10; independent plan review skipped).
- `server/caddy/Caddyfile`: `curves x25519mlkem768` in both site `tls` blocks; covers DoH, profile/public pages, HTTP/3.
- DoT `:853` unchanged — dnsdist `ecdheCurves` needs dnsdist ≥2.2.0 (stable repo maxes at 2.1.4, 2.2.0 alpha only); stays open as roadmap 12 stage 6b (owner request: recorded here).

**Walkthrough Summary**:
- `server/caddy/Caddyfile`: `curves x25519mlkem768` added after `protocols tls1.3` in the `{$DOMAIN}` and `*.{$DOMAIN}` `tls` blocks.
- Docs updated in the same change: roadmap stage-6 line (6a done, 6b blocked), client-inventory decision line, KI-01 listener lines, KI-03 §4 TLS paragraph, conventions Repo checklist TLS line, Finnish manual `02-reference.md` excerpts + TLS paragraph and `06-technologies.md` table row + checklist item 6.
- `npm run check`: 902/902 tests pass, typecheck/lint/format clean.
- Change review round 1 (full-review): no findings.

**Evidence**:
- Verified: `curves` accepts `x25519mlkem768` — Caddy tls directive docs this session; verifier re-checked against current Caddy docs.
- Verified: `ecdheCurves` is new in dnsdist 2.2.0; PowerDNS stable repo for trixie has 2.1.x only — dnsdist config reference + repo.powerdns.com this session.
- Verified: DoH/`check`/`add-profile` probes do a real TLS handshake to `127.0.0.1:443` via node:tls — `core/dnsdist/doh.ts:18-25`, `core/checks/probes.ts:34-36`, `core/profiles/lifecycle.ts:77-80` read this session.
- Verified: `npm run check` — 902 pass, 0 fail, this session.
- Unverified: live `:443` handshake behavior — needs owner deploy + openssl probes on mini (plan Manual Verification steps).

**Execution Rules**:
- None beyond repo conventions.

**Current Status / TODOs**:
- [x] plan approved
- [x] implement config + docs changes
- [x] local checks (`npm run check`)
- [x] change review (round 1, no findings)
- [ ] commit + push
- [ ] owner deploy + TLS probes on mini (plan steps 1–9)
- [ ] later: dnsdist ≥2.2.0 → DoT `:853` `ecdheCurves` (roadmap 12 stage 6b)

**Blockers**: DoT half blocked on dnsdist ≥2.2.0 (alpha only today)

**Files Modified**: server/caddy/Caddyfile, docs/plans/roadmap.md, docs/plans/client-inventory.md, docs/ki/server/01-architecture-and-flow.md, docs/ki/server/03-security-and-networking.md, docs/ki/conventions.md, docs/manual/02-reference.md, docs/manual/06-technologies.md, docs/work-log.md
**Plan**: .agents/plans/hybrid-curves-443.md
**Git Context**: main; all changes uncommitted
**Cycle**: Started 2026-12-05 14:01; Finished -; Plan rounds -; Change rounds 1; Owner steps -/-

**Verification Status**: Verified - No Issues
**Pushed**: No
**Deployed**: No
**Status**: In progress

## [2026-12-05 13:26] [nxd] [main] tls 1.3 minimum (roadmap 12 stage 5)

**Objective & Rationale**: stage 5 of the post-quantum migration — require TLS 1.3 on Caddy's public endpoints and dnsdist's DoT listener; stage-4 inventory proved all active clients support it.

**Implementation Plan Summary**:
- Plan: [tls13-minimum.md](file:///Users/markus/nxd/.agents/plans/tls13-minimum.md) — approved by owner 2026-12-05, not started (Planned, complexity 3/10; independent plan review skipped).
- `server/caddy/Caddyfile`: `protocols tls1.3` in both site blocks; `server/dnsdist/dnsdist.conf`: `minTLSVersion="tls1.3"` in `addTLSLocal` options.
- Owner accepted the residual risk: `nxd/public` demo clients cannot be inventoried, a pre-TLS-1.3 client would fail there.
- Owner verifies on mini after deploy: TLS 1.2 refused, TLS 1.3 works on `:443` and `:853` (`openssl s_client`), `check` green.

**Walkthrough Summary**:
- `server/caddy/Caddyfile`: `{$DOMAIN}` gained `tls { protocols tls1.3 }`; `*.{$DOMAIN}` gained `protocols tls1.3` inside its existing `tls` block. `server/dnsdist/dnsdist.conf`: `minTLSVersion="tls1.3"` added to `addTLSLocal`.
- Docs updated: roadmap stage-5 line done, KI-01/03 + conventions Repo checklist, `02-reference.md` excerpt + TLS note, `06-technologies.md` checklist item 5.
- Change review round 1: 2 low findings — premature probe-result claim in roadmap (reworded to intent) and no probe covering the wildcard site block on `:443` (two plan steps added); round 2 clean.

**Evidence**:
- Verified: `protocols <min> [<max>]` Caddyfile syntax — Caddy tls directive docs this session.
- Verified: `minTLSVersion` values `tls1.0`…`tls1.3`, dnsdist ≥1.4.0 — dnsdist config reference this session; mini runs dnsdist 2.1.4 (client-inventory.md:44).
- Verified: current `addTLSLocal` options — `server/dnsdist/dnsdist.conf:721` read this session.
- Verified: `check`'s DoT probe uses `node:tls` with defaults (TLS 1.3-capable) — `core/checks/probes.ts:85-90` read this session.
- Verified: `deploy` on mini applied `7a74219` (both services restarted) — owner-pasted output this session.
- Verified: TLS 1.2 refused (`tlsv1 alert protocol version`) and TLS 1.3 accepted on `127.0.0.1:443` (both site blocks) and `127.0.0.1:853`; all negotiated `X25519MLKEM768` — owner-pasted `openssl s_client` output this session.
- Verified: `file-check accept` + `check` all OK — owner-pasted output this session.

**Execution Rules**:
- None beyond repo conventions.

**Current Status / TODOs**:
- [x] plan approved
- [x] implement config + docs changes
- [x] local checks (`npm run check` — 902 tests pass)
- [x] change review — 2 rounds, clean (`.agents/reports/review-tls13-minimum.md`)
- [x] commit + push (`7a74219`)
- [x] owner deploy + TLS probes on mini (plan steps 1–7 — all passed)

**Blockers**: None

**Files Modified**: server/caddy/Caddyfile, server/dnsdist/dnsdist.conf, docs/plans/roadmap.md, docs/ki/conventions.md, docs/ki/server/01-architecture-and-flow.md, docs/ki/server/03-security-and-networking.md, docs/manual/02-reference.md, docs/manual/06-technologies.md, docs/work-log.md
**Plan**: .agents/plans/tls13-minimum.md
**Git Context**: `7a74219` require tls 1.3 on public endpoints (pushed; `origin/main` == HEAD)
**Cycle**: Started 2026-12-05 13:26; Finished 2026-12-05 13:43; Plan rounds -; Change rounds 2; Owner steps 7/7

**Verification Status**: Verified - No Issues
**Pushed**: Yes (7a74219)
**Deployed**: Yes (7a74219)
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

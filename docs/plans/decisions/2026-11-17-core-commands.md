# Decision: how `core/` and `commands/` split their work before the API

Date: 2026-11-17. Report only — nothing was changed.

**In short:** option 2 was decided (2026-11-17). The functions the API needs (users, profiles, accounts, own domains, usage) become typed core functions. "Typed" means they take checked values and return data, and on failure they throw an error that has a kind. The command files take over the argument parsing, the printing and the exit codes. Every swallowed failure becomes a real error. Widened 2026-11-18 (Q1): all commands convert to the typed shape before the API — jobs and reports included (steps 5a/5b); the API has no deadline, the base goes uniform first. Every open question was answered with the recommendation (Q4 = (b)); the answers are in the "Open questions for the owner" section.

## Question

Should core functions stop being "commands in disguise" (taking the raw argument list, printing text, returning an exit code), so that the command files parse, call and print, and the API can call the same core functions?

## Current state

**Core functions are shaped like commands.** They take `(ctx, args: string[], io)`, check the arguments, print, and return an exit code:

- `core/users/who-ecs.ts:14-60` checks the argument (`:19-31`), reads `users.lua`, prints rows (`:55-57`) and returns `1` or the child's exit code (`:48-51`).
- `core/users/add-user.ts:19-129` parses two argument forms (`:30-51`), checks quotas (`:62-83`), prints, returns a code.
- `core/users/show-profile.ts:13-61` prints a "not found" error on **stdout** (`:44`), as the bash script did.

**Command files only re-export them.** `commands/users/who-ecs.ts:6` is `export const main = whoEcs;`, and `commands/checks/check-all.ts:6` is the same. 48 of the 51 files in `commands/` are such aliases. The other three are `file-check.ts`/`trim-stats.ts` (they map the arguments) and `collect-evidence.mts` (standalone on purpose). `tests/commands/delegation.test.ts:106-` pins that each `main` IS the core function. So `core/` and `commands/` hold files with the same names (`core/checks/check-all.ts` ↔ `commands/checks/check-all.ts`).

**Folder names (premise check):** the folders are already plural on both sides: `core/checks/` and `commands/checks/`. `commands/check/` does not exist. Old `check/` names remain only in history text and one stale comment (`tests/commands/delegation.test.ts:2`). The real mismatches are elsewhere:
- `commands/users/` holds commands whose logic lives in `core/accounts`, `core/dnsdist`, `core/pihole`, `core/profiles` and `core/users`.
- `core/checks/` has both `check-ports.ts` (the command) and `ports.ts` (its pipeline).
- `core/dnsdist/` has both `rate-limit.ts` (the command) and `ratelimit.ts` (the refusal-counter reader).

**Core already has a typed layer below the command layer.** Examples: `parseUsersLua` (`core/users/users.ts:16`), `findAccount` (`core/accounts/accounts.ts:23`), `ownAdd` returning `{ok, message}` (`core/pihole/own-domains.ts:249-298`), `applyLimit` returning `{ok, message}` (`core/dnsdist/limits.ts`, write path `:100-183`). The command-shaped files sit on top of these.

**Commands call commands inside core.** They fake stdin or capture stdout to do it:
- `add-user` captures add-profile's output and keeps 4 lines, and **ignores its exit code** (`core/users/add-user.ts:90-117`, the `| head -n 4` port). Proof that this hides a failure: when `add-profile` fails and the limit is 0, nothing after `:118` fails. `add-user` then prints `show links: …` and exits 0 (`:119-128`). The existing test pins the masking (`tests/core/users/add-user.test.ts:116-`).
- `del-user` feeds `"yes\n"` as stdin to `delProfile` (`core/users/del-user.ts:63-67`).
- `add-profile` mutes `updateProfile`'s output (`core/users/add-profile.ts:300-301`).

**Prompts live in core.** `confirm`/`confirmPartial` are called in `core/accounts/del-account.ts:58`, `core/users/del-profile.ts:72`, `core/users/del-user.ts:55` and `core/pihole/allow-domain.ts:34`. The API cannot answer a prompt. The plan already says prompts need a non-interactive path (`docs/plans/api-v1.md:157`).

**Error handling today:**
- `runEntry` catches any thrown error, prints its message and exits 1 (`core/runtime/cli.ts:141-155`).
- Commands turn a failed child program into its exit code with `execCode` (13 core files).
- The rule is "failure = non-zero exit + lowercase stderr" (`docs/ki/conventions.md:28`).

**Hidden errors from the second scan report** (`.agents/reports/workarounds-core-commands-server.md` #1–#7). Spot-checked in the code this session:

| # | Where | What is swallowed |
|---|---|---|
| 1 | `core/dnsdist/limits.ts:121-146` | `install` of the new `limits.lua` fails → the check then passes on the OLD file → "limit set" is printed |
| 2 | `core/checks/ports.ts:18-33` | journalctl failure looks the same as "no drops" (exit code = last grep's) |
| 3 | `core/system/public-page.ts:31-47`, `core/system/build-public-page.ts` (13 "tolerated" spots) | page reported enabled/built after file errors |
| 4 | `core/system/trim-caddy-log.ts:33` | `find` failure ignored (`allowFail`) |
| 5 | `core/system/backup-infra.ts:171-180` | teleporter export fails → backup continues, status file looks fine |
| 6 | `core/dnsdist/limits.ts:176-181` | dnsdist restart for the per-IP limit fails silently |
| 7 | `core/pihole/sync-pihole-clients.ts:56-85` | row failures only on stderr; exit = last reload |

The same pattern, not on that list: `del-user` swallows the failure to clear the rate limit and the own-domain cleanup, then prints "user … deleted." (`core/users/del-user.ts:72-114`).

**What the API needs** (`docs/plans/api-v1.md:160-170`, phases `:188-195`):
- Phase 1, read: account overview, users, profiles, usage.
- Phase 4, write: add/delete user and profile, install view + rotate a secret, allow/deny/delete own domains, stats on/off.
- Owner only: create account, quotas.
- `api-ctl.ts` sits at `commands/api/` (`:155`, `:182`), calls core directly and prints JSON (`:149-150`).

**Output that machines read**, which must stay byte-identical. These are listed as couplings in `docs/ki/conventions.md:110-112`:
- `file-check` output, parsed by check-all and check-details.
- `/var/lib/nxd-updates/status`.
- `/var/lib/admin-audit/files.log`.

Also byte-identical: the `commands` list (golden test `tests/core/system/commands.test.ts:10`) and `stats.json`. The owner manuals do not quote command output: grep in `docs/manual/` for "show links", "DoT test", "cancelled", "no profile owns" and "per-IP limit" found nothing.

## Options

### 1. Keep as is; fix the seven hidden errors in place

- Cost: low. Seven small fixes, no change of shape.
- Risk: medium, and it comes later. `api-ctl` would have to call command-shaped functions with a fake stdin and a captured stdout, then read human text back into JSON. Any wording change in a message breaks the API. The prompts still block.
- Makes easier: nothing new. The "commands calling commands" quirks stay.

### 2. Typed core for what the API needs; one error rule everywhere; jobs keep their shape (recommended)

The functions for users, profiles, accounts, own domains, limits and usage become typed. The command files parse, call core and print. All commands go through one error-to-exit mapping. Scheduled jobs and reports (`core/system/*`, `core/checks/check-all.ts`, `check-details.ts`, `why.ts` and others) keep `(ctx, args, io)` for now and only get the error fixes and the duplicate fixes. Their product IS text, and only the command calls them.

- Cost: medium. 26 commands change shape over 4 steps. Their tests split into data tests (core) and exact-text tests (commands).
- Risk: low to medium. The success text is held by tests that move unchanged. Only the listed quirk changes alter the expected text.
- Makes easier: `api-ctl` calls the same functions as the CLI and gets data plus an error kind. Prompts sit in one place (the command). Command-to-command calls with fake stdin disappear.

### 3. Convert all 48 commands before the API

- Cost: high. The 22 job and report commands have no second caller, so typed results there buy only a different test style.
- Risk: medium. A large rewrite of the reports (`check-all.ts` 574 lines, `check-details.ts` 496 lines) that `check` relies on daily, and it delays the API.
- Makes easier: one uniform shape. That can still come later, one job at a time, when something touches a job.

## Recommendation: option 2

It puts the work where the API needs it, it removes the worst bash quirks (the ones that hide failures), and it leaves alone the reports nobody else calls.

### Target shape

**Core functions:**
- Take checked, typed values, not an argument list.
- Return data: plain objects that can be turned into JSON, with no formatting.
- Throw a typed error on failure.
- Never read stdin, never print, never return an exit code.
- Still check their inputs with `core/pure/validate.ts`. Checking twice is required (`api-v1.md:155`).
- A lookup of one thing that does not exist throws "not found". A search or list returns `[]`.

**Command files:**
- Parse the argument list (count, forms such as `add-user <id>` vs `<account> <name>`, defaults).
- Ask the confirm questions.
- Call core.
- Format the output.
- Return 0. Errors are thrown and mapped in one place.

**Jobs and reports:** same shape as the rest since 2026-11-18 (Q1) — core returns the data, the command formats it (steps 5a/5b). They follow the same error rule.

**Error type.** One new file `core/runtime/errors.ts`, next to its closest peer: `ExecError` lives in `core/runtime/exec.ts`.

```ts
export type NxdErrorKind =
  | 'conflict'   // exists already
  | 'failed'     // a step failed or was only partly done (message says what was done)
  | 'invalid'    // a value does not pass validation
  | 'limit'      // quota or rule limit reached
  | 'not-found'
  | 'usage';     // wrong argument shape — thrown only by commands/

export class NxdError extends Error {
  readonly kind: NxdErrorKind;
  constructor(kind: NxdErrorKind, message: string) {
    super(message);
    this.kind = kind;
  }
}
```

Fields are declared, not constructor parameter properties. Parameter properties are not "erasable syntax" (`docs/ki/conventions.md:28`). Messages stay lowercase and are the exact texts printed today.

**Error → exit code and message.** There is one mapping, `runMain(main, ctx, args, io)`, exported from `core/runtime/cli.ts`. `runEntry` uses it, and so do tests.

| Thrown | stderr | exit |
|---|---|---|
| `NxdError` (any kind) | its message | 1 |
| `ExecError` (child failed) | its message | `execCode(err)` — keeps today's child-code pass-through |
| anything else | its message | 1 (as `cli.ts:151-155` today) |
| answer "no" at a confirm prompt | not an error: the command prints `cancelled` on stdout, exit 1 (as today) | 1 |

Later, `api-ctl` maps the same `kind` to its JSON error. That is not designed here.

**Partial success** is an error of kind `failed` whose message says what did happen, for example `limit saved, but dnsdist restart failed: …` (#6). A loop over rows (#7) handles every row, keeps the failures, and throws once at the end: `3 of 10 clients failed`, with per-row lines still on stderr.

**No swallowed failures** outside the approved cases (Q4 = (b), Q5 = yes).

### Worked example: `who-ecs`

`core/users/ecs.ts`. The concept is the ECS address, so the module gets that name, not the command name.

```ts
export interface EcsOwner {
  account: string;
  group: string; // Pi-hole group; '' from the db becomes 'Default'
  profile: string;
  user: string;
}

export const findEcsOwners = async (
  ctx: ServerContext,
  address: string,
): Promise<EcsOwner[]> => {
  const ip = parseEcsAddress(address);
  if (ip === null) {
    throw new NxdError('invalid', `not an ECS address: ${address.replace(/\/32$/, '')}`);
  }
  const rows = parseUsersLua(readIfExists(ctx.usersLua) ?? '').filter((p) =>
    p.ecs.startsWith(`${ip}/`),
  );
  if (rows.length === 0) {
    throw new NxdError('not-found', `no profile owns ${ip}`);
  }
  const grp = await clientGroups(ctx, ip, { strict: true });
  const group = grp === '' ? 'Default' : grp;
  return rows.map((p) => ({ account: p.acct, group, profile: p.profile, user: p.user }));
};
```

`commands/users/who-ecs.ts`:

```ts
export const main = async (ctx: ServerContext, args: string[], io: Io): Promise<number> => {
  const address = args[0];
  if (!address) {
    throw new NxdError('usage', 'usage: who-ecs <ip>[/32]');
  }
  for (const o of await findEcsOwners(ctx, address)) {
    io.out.write(`${o.account} ${o.user} ${o.profile} ${o.group}\n`);
  }
  return 0;
};
```

What changes, and what does not:
- Success output and all error texts stay the same (`tests/core/users/who-ecs.test.ts:28,46,50,53,56`).
- Dropped quirk: the Pi-hole group was queried once per row with the same address (`core/users/who-ecs.ts:43-46`). Now it is queried once.
- On a database failure, no partial rows print before the error. The exit code is still the child's (`ExecError` row of the mapping).
- The row filter changes from a grep on the raw line (`who-ecs.ts:34-36`) to the parsed `ecs` field. These are the same rows unless a hand-edited row has two `ecs=` keys (`users.ts:3-5`).

### Naming rules

1. A core module is named after its concept, never after a command:
   - `core/users/ecs.ts`, not `who-ecs.ts`.
   - Profile actions go to the existing `core/profiles/` folder (`update-profile.ts`, `update-all-profiles.ts`, `mobileconfig.ts` are already there), not `core/users/profiles.ts` — all profile logic lives in one place.
   - Limit logic goes to the existing `core/dnsdist/limits.ts`; the command logic in `core/dnsdist/rate-limit.ts` merges into it and that file goes away.
   - Use an existing concept module when there is one (`users.ts`, `accounts.ts`, `own-domains.ts`, `limits.ts`, `stats.ts`).
2. Core functions are verb + concept: `findEcsOwners`, `getProfile`, `listUsers`, `addUser`, `deleteUser`, `setStatsFlag`. No command words such as `show`, `report`, `Cmd` or `main` (today: `showProfile`, `usageReport`, `updateProfileCmd`).
3. Folder names stay as they are, plural `checks` on both sides. `commands/<group>/` paths are deployed (`server/links`, cron, systemd, the sudoers path in `api-v1.md:155`). Renaming them costs deploy changes and gains nothing. Fix the stale `check/` comment (`delegation.test.ts:2`) when that file is touched.
4. Jobs and reports follow rules 1–2 like every other command (changed 2026-11-18): the core module is named after the job's concept and its functions are verb + concept; only the command file keeps the deployed job name. The same-named-pair exception no longer exists.
5. Formatting shared by several commands goes to `core/pure/format.ts` (rule `docs/ki/conventions.md:113`). Formatting used by one command stays in that command file.

### Bash quirks: drop or keep

Drop. Each one is listed in its step's plan, with the test lines that change:
- `add-user` ignoring add-profile's exit code (`add-user.ts:90-104`). A failed profile now stops add-user. **Keep** the 4-line summary: the cut hides the secret DoH/DoT/download lines and points to `show-profile`. On success the output stays byte-identical.
- Commands calling commands through fake stdin or captured stdout (`del-user.ts:63-67`, `add-user.ts:94-100`, `add-profile.ts:300-301`). Core calls core.
- Swallowed failures #1–#7 and in `del-user` (`del-user.ts:72-114`).
- Repeated identical queries (who-ecs, above).
- Octal number parsing of arguments: `usage 010` = 8 days and `08` is an error (`core/dnsdist/usage.ts:15-26`); the same for debug minutes (`core/pure/validate.ts:69-71`). Approved (Q3).
- `del-user`'s special EOF prompt (`confirmPartial`, `cli.ts:100-111`): use the same `confirm` as the other deletes (Q6).
- Errors on stdout: "profile not found" (`show-profile.ts:44`, `del-profile.ts:65`) and "user not found" (`del-user.ts:49`) move to stderr (Q2).
- check-ports exit 1 for "nothing dropped": becomes 0. Exit is non-zero only when the journal could not be read (Q7).

Keep byte-identical:
- The machine-read formats above (file-check output, status files, files.log, stats.json, the `commands` list).
- All success output of the commands.
- All error message texts (only the stream changes, where Q2 says so).

### Test strategy

- **Core tests** assert the returned data and the thrown error (`assert.rejects` checking `kind` and `message`). No fake `io`.
- **Command tests** in `tests/commands/<group>/<cmd>.test.ts` (mirrors `commands/`, coupling `docs/ki/conventions.md:121`). They run `runMain` and assert the exact stdout, stderr and exit code. The text checks that exist today move here **unchanged**. A changed expected string is allowed only for a quirk the step's plan lists.
- **One test for `runMain`** covering the four mapping rows.
- **`tests/commands/delegation.test.ts`** loses each pair as its command is converted and is removed with the last one.
- **Coupling line** `docs/ki/conventions.md:114` ("wrapper main ↔ core export") changes to "command ↔ the core functions it calls; command tests pin output".
- **Every step:** `tsc`, `eslint`, `prettier --check` and `node --test tests/` (Local checks, `docs/ki/conventions.md:53-57`).

### Migration steps (one task each)

The small duplicate fixes from both reports are folded in only where the step already edits that file. "First report" = `~/scan-reports/workarounds-2026-11-17-first.md`; "second report" = `.agents/reports/workarounds-core-commands-server.md`.

0. **Foundation.** — **done** 2026-11-17, commit `implement core/commands split step 0`.
   - `core/runtime/errors.ts`, plus `runMain` in `cli.ts` with `runEntry` using it, plus the mapping test.
   - Fold: the inline error-text expression at `cli.ts:152` becomes one shared `errText` helper (first report #13, 4th bullet).
   - The `who-ecs` conversion from above, as the template.
   - Audit every error message the API may return for secrets (DoH paths, DoT names, download paths, tokens); list any found and fix them in this step.
1. **Read side for API phase 1: users, accounts, usage.** — **done** 2026-11-18, commit `implement core/commands split step 1`.
   - Commands: `show-users`, `show-user`, `show-profile` (install view data), `show-account`, `show-accounts`, `usage`.
   - Fold: a `requireUser` helper next to `resolveUser` (first report #13, 2nd bullet); one "collect `key="…"` values" helper next to `luaField` (first #13, 3rd bullet: `show-user.ts:46`, `accountRowStats`); `awkNum` once in `core/pure/format.ts` for `stats.ts`/`ratelimit.ts` (first #1, second #8) — same file, so collapse `fmt`'s sed-loop into one regex too (first #8); drop octal days (second #10, first D4) if Q3 = yes.
2. **Write side for users and profiles: API phase 4, part 1.** — **done** 2026-11-18, commit `implement core/commands split step 2`.
   - Commands: `add-profile`, `add-user`, `del-profile`, `del-user`, `rotate-doh-path`, `rotate-dot-name`, `rotate-download-path`, `set-stats`, `update-profile`, `update-all-profiles`, `rate-limit`.
   - Prompts move to the commands.
   - The new profile functions land in `core/profiles/` (naming rule 1).
   - Fixes: hidden errors #1, #6 and the `del-user` swallows; the `head -n 4` masking.
   - Fold: `openssl rand` → `randomBytes` (first #7: `add-profile.ts`, `rotate-*.ts`); `limits.ts` install duplication → `atomicRewrite` + one install helper (first #11); `errText` in `del-user.ts:21`; `mobileconfig.ts` swaps its inline `openssl x509 -enddate` call for `certEnddate` (first #6 — the `probes.ts` half folds in step 5a).
3. **Own domains and Pi-hole clients: API phase 4, part 2.** — **done** 2026-11-18, commit `implement core/commands split step 3`.
   - Commands: `allow-domain`, `deny-domain`, `del-domain`, `show-domains`, `sync-pihole-clients`.
   - Fixes: hidden error #7 (`sync-pihole-clients` now exits non-zero with `N of M clients failed` when rows fail).
   - Fold: `errText` in `sync-pihole-clients.ts:23`; `requireUser` in `resolveOwnTarget`.
   - The SQL-vs-REST question (first report D3) stays out of scope.
4. **Owner-only account commands.** — **done** 2026-11-18, commit `implement core/commands split step 4`. `add-account`, `set-quota`, `del-account` (prompt moves out).
5a. **Jobs and reports, `core/checks/*` — convert to the typed shape** (decision change 2026-11-18, Q1) — **done** 2026-11-18, commit `implement core/commands split step 5a`. Core returns the data, the command formats it; output stays byte-identical as for the other steps (the machine-read formats and every success text).
   - Commands: `check`, `details`, `why`, `check-ports`, `debug-user`, `debug-log`, `reset-logs`, and `file-check` — its logic is `core/checks/files.ts`, only its command file sits in `commands/system/`.
   - Hidden error #2 (folds the journalctl pipeline duplicates and the shared kernel-since argv, first #4 `checks/` sites — the `live.ts` follower merge is in 5b); check-ports exit 1 for "nothing dropped" becomes 0 (Q7).
   - Fold: `awkNum` in the five `checks/` files; `execCode` inline copy (first #3: `debug-user.ts`); `sedValues` copies (first #2: `probes.ts`, `status.ts`); `arithWord` → `Number` and `bashTestInt` overflow emulation in `debug-user.ts`/`probes.ts` — cosmetic, keep or simplify (first D4); drop octal debug minutes (Q3 = yes).
   - Fold (scan remainders — files this step already edits): `free` → `/proc/meminfo` (first #5: `machine.ts`, callers `check-all.ts`/`check-details.ts`); `openssl x509` → `X509Certificate` (first #6: `probes.ts` — the `mobileconfig.ts` half folds in step 2); Caddy log regexes → `JSON.parse` (first #10: `check-details.ts`, `check-all.ts` — the `live.ts` site is in 5b); `globSync` walk (first #12: `check-details.ts`); `hms` → `localYmdHms` and share `countList`/`sortNumDesc` (first #13: `check-details.ts`, `machine.ts` — the `live.ts` site is in 5b); cpuidle numeric sort (first #14: `machine.ts` — its `trim-caddy-log` bullet is superseded by the logging decision deleting that file); `installAs` create-case helper (first #11 remaining site: `debug-user.ts` — the `sync-dnsdist-cert.ts` site is in 5b).
5b. **Jobs and reports, `core/system/*` and the rest — convert to the typed shape** (Q1). Same byte-identical rule.
   - Commands: `backup-infra`, `backup-disk`, `build-public-page`, `public-page`, `live`, `ovh-dyn`, `public-stats`, `restore-test`, `safesearch-update`, `sync-dnsdist-cert`, `update-caddy`, `commands`, and `trim-stats` (core side `core/dnsdist/stats.ts`). `collect-evidence` stays standalone (no core file); `deploy` is `server/deploy.ts`, not a core/commands pair.
   - Hidden errors #3 and #5 (after Q4 = (b)). #4 is moot — the logging decision deleted `trim-caddy-log.ts`.
   - Fold: `execCode` inline copies (first #3: `update-caddy.ts`, `sync-dnsdist-cert.ts`, `backup-disk.ts` — now reachable; the `deploy.ts` copies stay out, class A #8); `sedValues` copy (first #2: `update-check.ts`); Caddy log regexes → `JSON.parse` (first #10: `live.ts`); `hms` → `localYmdHms` and share `countList`/`sortNumDesc` (first #13: `live.ts`); `journalctl -k -f` ×3 → one stream feeding the matchers (first #4: `live.ts`); `installAs` create-case helper (first #11 remaining site: `sync-dnsdist-cert.ts`).

Each step updates the KI docs (`docs/ki/core/01-shared-core.md`, `docs/ki/server/06-conventions.md:25-26`) and the conventions coupling line. The owner manuals change only where a step changes behavior you can see (Q2, Q3, Q6, Q7).

## Open questions for the owner

1. Scope: typed core for the API commands only (steps 0–4), with jobs and reports keeping their shape (step 5 = error fixes only)? My recommendation: yes. **Decided (2026-11-17): yes. Changed (2026-11-18): all commands — jobs and reports convert too (steps 5a/5b), before the API; the API has no deadline, the base goes uniform first.**
2. "profile not found" / "user not found" printed on stdout today: move them to stderr like every other error? Recommendation: yes. **Decided (2026-11-17): yes.**
3. Drop the octal reading of `usage` days and debug minutes (`010` = 8, `08` = error)? Recommendation: yes. **Decided (2026-11-17): yes.**
4. Backup when the Pi-hole export fails. Choices: (a) stop the backup, (b) finish the backup, record "teleporter missing" in the status file and exit non-zero, (c) keep it tolerated. Recommendation: (b). It changes the status file format, so the `check` readers change in the same step. **Decided (2026-11-17): (b).**
5. Probe results that are already shown in the output (add-profile's "DoT test: FAIL", version probes in update-caddy and backup-infra): approve them as "reported, not swallowed"? Recommendation: yes. They are results, not hidden failures. **Decided (2026-11-17): yes.**
6. `del-user`: use the same prompt rule as the other deletes (end of input without an answer = no)? Recommendation: yes. **Decided (2026-11-17): yes.**
7. `check-ports`: exit 0 when nothing was dropped, non-zero only when the journal could not be read? Nothing in the repo reads its exit code (check and details read only the text: `check-all.ts:161`, `check-details.ts:289`; it is not in cron). Do any of your own scripts read it? Recommendation: change it. **Decided (2026-11-17): yes — no owner scripts read check-ports' exit code.**

## Could not be verified

- That today's success output matches the deleted bash scripts in every case. The tests pin a subset (`docs/plans/ts-core.md:316`).
- Whether your own habits or scripts outside the repo depend on exit codes (sync-pihole-clients; check-ports settled — no owner scripts read it, Q7).
- That no error message contains a secret (DoH path, DoT name, download path, token). Not audited at report time; the audit is now a step 0 task, needed before the API returns messages to customers.
- The API needs are from a draft plan (`docs/plans/api-v1.md:127`). Phase content may still change.
- Line references from the scan reports were spot-checked only for #1, #2, #3 (public-page), #4, #5, #7, add-user, del-user, who-ecs and show-profile. The rest are taken from the reports.
- The code in the worked example was not compiled, linted or tested.
- That `parseUsersLua`'s parsed `ecs` field finds the same rows as the raw-line grep on hand-edited files.

# Decision: where the DNS business data lives — Lua files, SQLite or JSON

Date: 2026-11-19. Report only — nothing was changed.

**In short:** option 3 was decided (2026-11-19): SQLite (`node:sqlite`, root-only) holds the data, and the `.lua` files dnsdist reads are generated from it inside the same transaction; `accounts.lua` goes away. Reason (owner): the target is B2B — MSPs with many customers — moving the data is cheapest now, before any customer, and the Phase 2 features (sub-accounts, roles, change history) need relations and transactions. The analysis and the recommendation below (option 2) are kept as written; the owner chose differently. Every open question at the end is now answered.

Decided with it (owner): a generated `.lua` file is validated before it replaces the old one, and the replace is atomic (temp file + rename). dnsdist silently keeps the old data when a load fails (`dnsdist.conf:27-30`), so an unvalidated generated file would go unnoticed and the database and the files would drift. The option-3 text does not spell this out — it is a requirement for the implementation (the `--check-config` check cannot catch a `users.lua` syntax error, see Current state).

## Question

Should `users.lua`, `accounts.lua`, `limits.lua` and `debug.lua` stay the place where the data is stored, with one shared typed reader/writer instead of today's sed/grep-style string edits? Or should a real store (SQLite, or JSON) hold the data and generate the `.lua` files that dnsdist reads? The answer must work for writes from both the CLI and the coming API, and must not block either MSP model (sub-accounts or customer labels).

## Current state

**Who reads which file** (repo-verified):

- dnsdist reads `users.lua`, `limits.lua`, `safesearch.lua` and `debug.lua`, and nothing else (`server/dnsdist/dnsdist.conf:14-16,54`). Each file is Lua code: dnsdist runs it with `load()` and keeps the table it returns (`:24-31`).
- dnsdist does **not** read `accounts.lua`. Only `core/` reads it (`core/accounts/accounts.ts`, `core/accounts/lifecycle.ts`, `core/profiles/lifecycle.ts:183-189`, `core/dnsdist/limits.ts:100`, `core/checks/check.ts:459`). It is a Lua file by name only.
- dnsdist checks the files for changes every third `maintenance()` call (`dnsdist.conf:148-155`). dnsdist calls `maintenance()` about once a second (dnsdist docs, "Performance Tuning" and "Dynamic Rule Generation"), so a new file is picked up within about 3 s. It compares the whole file text with the last one it loaded (`:26`). The `_ip` limit is read only at start-up (`:93`), so changing it needs a restart (`core/dnsdist/limits.ts:149-152`).
- If the file does not load (syntax error) or its code fails, dnsdist **silently keeps the old data** (`dnsdist.conf:27-30`). Nothing reports it.
- In `core/`, 18 files read these files, mostly with regexes on the raw text (for example `luaField` `core/users/users.ts:16-19`, `acctLines` `:54-56`, `dohTokens` `:147-149`, `findAccount` `core/accounts/accounts.ts:29-41`). 33 test files build these files as text fixtures.

**How writes work today** (repo-verified):

- `limits.lua` and `debug.lua` are **already** written the safe way: parse the whole file, change a map, render the whole file (`core/dnsdist/limits.ts:67-80,119-127`, `core/dnsdist/debug.ts:47-58,91-103`).
- `users.lua` and `accounts.lua` are edited **line by line**, copying what the old bash `sed` commands did: insert a row before the last line (`core/users/users.ts:218-246`), delete every line that contains a text (`:176-188`), replace the first match on a line (`:190-216`), add or strip `, stats=false` (`:248-268`), rewrite quota digits (`core/accounts/accounts.ts:43-66`), drop the last line and append (`:68-85`, its comment says "bug-compatible"). Several helpers keep bash quirks on purpose, for example `userProfilePairs` (`users.ts:79-93`).
- Values go into the Lua text **without escaping** (`users.ts:234-237`, `accounts.ts:84`). It is safe today only because every input is checked first (for example the contact check `core/accounts/lifecycle.ts:27`). dnsdist runs `users.lua` as code, so a value with a `"` in it could inject Lua code into dnsdist.
- Each single write is atomic: temp file + rename, owner and mode kept (`core/runtime/fsx.ts:76-95`). dnsdist never sees a half-written file.
- There is **no lock** anywhere (search for `flock|lockfile|.lock|O_EXCL|'wx'` in `core/`, `commands/`, `server/`: no matches). Node has no file lock built in (`fs.flock` is `undefined` on Node v26.13.1, checked this session).

**What goes wrong with two writers at once** (by reading the code; never seen in practice — today one admin runs one command at a time):

- `addProfile` checks for a duplicate, checks the profile quota and picks the next free ECS address from its first read (`core/profiles/lifecycle.ts:143-160,189-198`), then inserts into a second, fresh read (`:253-269`). Two `add-profile` runs at the same time can both pass the checks and get **the same ECS address**, or go over the quota.
- When a later step fails, `addProfile` writes its **old copy back** over the file (`lifecycle.ts:239-248`, plain `writeFileSync`). That erases any row another command added in the meantime.
- `deleteProfile` and the rotate commands share one backup name, `users.lua.bak` (`lifecycle.ts:391,463`). Two runs overwrite each other's backup.
- `addAccount` writes `accounts.lua` and then `limits.lua` in two separate steps (`core/accounts/lifecycle.ts:74,81`).
- The API plan runs each API request as its own root process `api-ctl.ts` (`docs/plans/api-v1.md:25,31`), and the CLI keeps writing too. So the lock must work **between processes**, not only inside one program.

**The safety check before each write is weaker than it looks:** the commands run `dnsdist --check-config` and restore the `.bak` when it fails (`core/dnsdist/limits.ts:142-147`, `core/profiles/lifecycle.ts:400-405`). Because of the silent ignore above (`dnsdist.conf:27-30`), this check cannot catch a `users.lua` with broken syntax. It only catches errors thrown while the rows are applied (for example a row without `user`, `:38`). This comes from reading the code; it was not tested on the server.

**Other places that depend on the files:**

- Backup: `opt/nxd/dns` is in the backup list (`core/system/backup-infra.ts:43-46`); `restore-test` expects `data/`, `users.lua` and `limits.lua` (`core/system/restore-test.ts:164-178`).
- file-check watches `/opt/nxd/dns` (`core/runtime/context.ts:96`, snapshot `core/checks/files.ts:37`), so every data change already shows up as a changed file until `file-check accept`.
- The Repo checklist ties all readers and writers of each format together (`docs/ki/conventions.md:107`).
- The API plan keeps login data in a separate SQLite file owned by the API user, and the DNS data stays in `data/*.lua` (`docs/plans/api-v1.md:15`). The API must never write DNS data except through `api-ctl.ts`, which checks ownership (`:31-32`).
- The read functions already return plain objects (`listUsers`, `getUser` `core/users/users.ts:283-342`; `listAccounts`, `getAccount` `core/accounts/accounts.ts:99-171`). So "JSON for the API" only means printing these objects with `JSON.stringify` in `api-ctl.ts`. No JSON data files are needed for that.

**Node and node:sqlite** (verified on the Mac this session; the server was not checked):

- The repo pins Node 26 (`.node-version`, `server/apt/nodejs.list` `node_26.x`, `core/runtime/node.ts:5`).
- Node v26.13.1 docs: `node:sqlite` is "Stability 1.2 – Release candidate" since v25.7.0. It is no longer "experimental", but not yet "stable". `DatabaseSync` is now a deprecated alias of `Database` (DEP0210).
- On the Mac with Node v26.13.1, `node:sqlite` loads with **no warning** printed (bundled SQLite 3.54.1). A file database in WAL mode with `BEGIN IMMEDIATE` worked.

## Options

JSON as the store is left out on purpose. dnsdist would still need generated Lua files, so it brings the same two copies as SQLite, but no transactions and no locking. It is a worse version of option 3.

### 1. Keep as is

- Cost: none now.
- Risk: grows with the API. Two writers at once can give two profiles the same ECS address, go over quotas, or lose a row (examples above). Unescaped values stay one missed input check away from code injection into dnsdist. Every new field needs new line-surgery code that copies bash quirks. A broken file is not detected.
- Makes easier: nothing. The roadmap's "most fragile seam" stays as it is.

### 2. Lua files stay the only store; one typed reader/writer and one lock (recommended)

- **Format:** the four files keep exactly today's layout, so dnsdist needs no change. `limits.lua` and `debug.lua` already work this way (whole-file render). `users.lua` and `accounts.lua` get the same treatment.
- **One shared row reader/writer:** `users.lua` and `accounts.lua` share one row shape (`{ key="text", key=N, key=false },` between `return {` and `}`). One strict reader turns the file into records. One writer turns records back into text and checks every value against its field's allowed characters again. It never escapes: a bad value stops the write with an error. Typed mappings per file stay in their own modules (`core/users/`, `core/accounts/`, per `docs/ki/core/01-shared-core.md:62-63`).
- **The reader is strict:** any line it does not understand stops the command with an error that names the line. This matters because a whole-file rewrite would silently delete anything the reader skipped (a comment or a hand-added field).
- **Every write is the same:** take the lock → read and parse → check (duplicates, quota, free ECS) → change the records → render → parse the result again and compare it with the records → atomic write (`atomicRewrite`, as today) → `dnsdist --check-config` (kept) → release the lock.
- **Lock:** one lock file for all four data files, for example `/run/lock/nxd-data.lock`, created with `open(…, 'wx')` (only one process can create it), holding the owner's process id. If the process in the file is dead, the lock is removed and taken. Otherwise the command waits a few seconds and then stops with "busy, try again". `/run` is cleared at reboot, so an old lock cannot survive a restart. This is the only new part (about 30 lines); Node has no built-in file lock.
- **Hard cases the plan must cover:**
  - `addProfile` holds the lock only for read → check → insert → dnsdist check, not during the 4 s wait and the probes (`lifecycle.ts:277-290`). If a later step fails, it removes **its own row** by its unique DoH path under the lock again. It does not write the old copy back.
  - `addAccount`/`deleteAccount` change `accounts.lua` and `limits.lua` under one lock.
  - The shared `.bak` file goes away: the old text is kept in memory and written back only if `--check-config` fails, under the same lock.
  - First run on the server: a read-only dry run that parses and renders the real files and shows any difference before anything is written.
- **Readers:** the 18 `core/` readers move from regexes to the typed records. Bash quirks on hand-edited rows go away (the tests that pin them change). This can be a later step than the writers.
- **MSP model:** sub-accounts = a new `parent="…"` field on account rows; customer labels = a new `label="…"` field on user rows. Both are just one more field in the record.
- Cost: medium. Writers in `core/users/`, `core/accounts/`, `core/profiles/lifecycle.ts`, `core/users/lifecycle.ts`, plus the lock in `core/runtime/`. Reader moves across 18 files and about 33 test files. KI and Repo checklist updates. No server-side change: dnsdist, backup, restore-test and file-check stay as they are.
- Risk: low. The file format stays the same, so going back = deploying the previous commit; the files are still valid. Main risk: a hand-edited row on the server that the strict reader refuses (the dry run shows it first).
- Makes easier: one way to read and write; values checked at write time (no Lua injection); safe for writes from the CLI and the API at the same time; new fields are cheap; and the first half of option 3 is done if it is ever needed.

### 3. SQLite holds the data; the Lua files are generated from it

- One root-only database (with `node:sqlite`, no npm package) holds accounts, users, profiles, limits and debug expiries. After each write, still inside the same transaction, the code renders `users.lua`, `limits.lua` and `debug.lua` for dnsdist (same layout as today). `accounts.lua` goes away, because only `core/` reads it.
- Gains over option 2: locking and crash safety come from SQLite (`BEGIN IMMEDIATE` + `timeout`; the lock is freed automatically when a process dies); unique rules in the database (ECS address, DoH path, DoT name, contact); joins for the API ownership checks; a change-history table for the later audit-log UI (B2B Phase 2) is easy.
- Costs: **two copies of the same data** (database + generated Lua), which must never drift. A hand edit of a `.lua` file is overwritten silently at the next write. Moving over needs: an import tool, a byte-compare of rendered output against today's files on the server, and a switch of all 18 readers and 33 test files. Backups need a consistent snapshot (`sqlite.backup()`) instead of a plain tar of a live file, plus a new backup path and new `restore-test` expectations. The database must live outside `/opt/nxd/dns` (its `-wal`/`-shm` side files would show up in file-check), so `LIST_PATHS` changes too. It depends on a module that is still a release candidate. Owner docs (data model, recovery) change.
- Risk: medium. Going back is still easy (the generated Lua files always hold the latest data, so deploying the previous commit works), but the move has many more steps and more places to get wrong.
- Makes easier: strong rules and queries when the data grows (many MSPs, many customers, history).

## Recommendation: option 2

The problem the scan found is not the file format. It is how the files are edited: line surgery copied from bash, no lock, and no checks at write time. Option 2 fixes exactly that and keeps one copy of the data in the format dnsdist already reads. Two of the four files already work this way. Option 3 fixes the same things, but adds a second copy, a migration, backup changes and a release-candidate dependency. At today's size (one family, then a few pilot MSPs) its extra benefits (unique rules, joins, history) are not needed yet. Option 2 does not block option 3 either: the typed records, the writer and the single write path are the parts option 3 would build first. Moving later only changes what sits behind that write path.

What this settles for the other inputs:

- **"Lua data files → JSON for the API"** (deferred item): done by `api-ctl.ts` printing the typed read results as JSON. No JSON files.
- **`docs/plans/api-v1.md` — one database or two:** two. The login database stays separate and owned by the API user. The DNS data stays in the root-owned Lua files and is written only through `api-ctl.ts`. This keeps the privilege boundary in `api-v1.md:31`. It holds for option 3 too (its database would be root-only).
- **node:sqlite watch condition (roadmap item 3):** unchanged. Option 2 does not use `node:sqlite`. The facts for when it is reviewed: release candidate since v25.7.0; no warning on Node v26.13.1 (Mac); new code should use `Database`, not the deprecated `DatabaseSync`.

Suggested order (each its own Planned task): (a) shared row reader/writer + lock + the server dry run; (b) move all writers to the single write path (the concurrency fixes land here); (c) move the readers and drop the bash-parity helpers.

## Open questions for the owner

1. **Option:** 1 (keep), 2 (typed Lua + lock) or 3 (SQLite + generated Lua)? Recommendation: **2**. **Decided (2026-11-19): 3** — B2B target (MSPs with many customers); moving the data is cheapest now, before any customer; Phase 2 features (sub-accounts, roles, change history) need relations and transactions.
2. **Hand edits:** do you ever edit `data/users.lua` or `data/accounts.lua` by hand on mini? Under option 2, the strict reader stops on lines it does not know, and the dry run shows them first. Under option 3, hand edits would be lost. Recommendation: no hand edits from now on; all changes go through the commands. **Decided (2026-11-19): no hand edits from now on; all changes go through the commands.**
3. **Login data:** confirm two databases, as above: the login database is separate and owned by the API user; DNS data is written only through `api-ctl.ts`. Recommendation: yes. **Decided (2026-11-19): yes — two databases; the login database is separate and owned by the API user; DNS data is written only through `api-ctl.ts`.**
4. **file-check and data files:** once customers change their own data through the API, every change will show up as file drift in `/opt/nxd/dns/data`. Keep watching them for now and decide at API phase 4? (One choice then: stop watching `data/` and log each data write to `/var/lib/admin-audit/` instead.) Recommendation: decide at API phase 4; no change now. **Decided (2026-11-19): decided now, as part of option 3 — file-check stops watching the generated `data/*.lua` files; instead `check` verifies each generated Lua file matches what the database produces, and every data write is logged to `/var/lib/admin-audit/` (who, what, when).**

## Could not be verified

- The Node version on mini, and whether `node:sqlite` prints a warning there. Only checked on the Mac (v26.13.1). This matters only for option 3 and for the API's login database. On mini: `node --version` and `node -e "require('node:sqlite')"` — expect `v26.…` and no warning line.
- What `dnsdist --check-config` does with a `users.lua` that has a syntax error. The claim that it passes comes from reading `dnsdist.conf:24-31`, not from a test.
- Whether every current file on mini goes through the strict reader unchanged (hand-edited rows, duplicate keys — the code comments mention them, `users.ts:4-5`, `accounts.ts:91`). The dry run in step (a) decides.
- That `/run/lock` exists on mini (Debian default; not checked).
- How large the data files on mini are. "Whole-file rewrite is fast enough" assumes hundreds of rows, not hundreds of thousands.
- That nothing outside this repo writes `data/*.lua`.
- The concurrency failures above come from reading the code. They were not reproduced.
- Lock edge case: if a crashed process's id is reused by another process, the lock looks alive and writes wait until the timeout. Rare; the error message should name the lock file.

## Seen on the way (not part of this decision)

- `docs/ki/conventions.md:107` says dnsdist's Lua readers of `users.lua`/`limits.lua`/`safesearch.lua` are "external to the repo", but they are in `server/dnsdist/dnsdist.conf:32-47`. Fix that line when this decision is implemented.
- dnsdist's silent ignore of a file that fails to load (`dnsdist.conf:27-30`) could log a warning. Separate small change; under option 2 a broken file should not be written in the first place.

## Roadmap follow-up — done 2026-11-19

Done when this file was moved into place: item 2 in `docs/plans/roadmap.md` links this decision, and its implementation tasks are written for option 3 (the suggested (a)–(c) order under "Recommendation" was for option 2). Notes added to item 6 (API v1) for questions 3 and 4 — both answered 2026-11-19: two databases confirmed, and the file-check choice was taken with option 3 (file-check stops watching `data/*.lua`, `check` verifies generated files against the database, every data write logged to `/var/lib/admin-audit/`); it is part of item 2's implementation tasks.

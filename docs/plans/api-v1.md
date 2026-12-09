# Plan: API and user app, version 1

Status: draft for owner review (2026-11-09). Built and tested on the home server before the VPS move; stays closed (WireGuard/LAN only) until NIS2, terms of use and status page are done.

## Goal

A customer manages their own account in a web app instead of the owner running CLI commands: sign in, see users and profiles, install a profile on a device, allow/deny domains, see usage.

## Stack

| Part | Choice | Notes |
|---|---|---|
| API | Node.js LTS + Fastify + TypeScript, TypeBox schemas | `api/`; schema validation on every route (strict allowlists, as `docs/ki/conventions.md` requires) |
| User app | Angular (standalone, signals), FI/EN | `clients/user/`; static build served by Caddy |
| Login data | SQLite file owned by the API user | accounts' emails, password/passkey data, sessions; DNS data stays in `data/*.lua` |
| Node | NodeSource apt repo, Node 26 LTS | decided 2026-11-13 (ts-core Q3–Q6); pin like dnsdist (`server/apt/`) |

## Architecture

```
browser ─https─> Caddy ─┬─ app.nxd.fi  → static Angular build (/srv/app)
                        └─ api.nxd.fi  → 127.0.0.1:8080 Fastify (user nxd-api, no root)
                                              │ sudo, fixed command list only
                                              ▼
                                       api-ctl.ts <action> <args>  (root, JSON out)
                                              │ calls shared core (core/) directly
                                              ▼
                                       data/*.lua, data.sqlite, dnsdist, profiles
```

- **Privilege boundary**: the API never runs as root. A single root entry point `api-ctl.ts` (sudoers: `nxd-api ALL=(root) NOPASSWD: /usr/bin/node /opt/nxd/commands/api/api-ctl.ts *` — the `*` is required: sudoers matches listed args exactly, and api-ctl validates them itself) accepts a whitelisted action and validated arguments, refuses anything else, runs non-interactively and prints JSON. Arguments are validated twice: Fastify schema and again in the shared core (`core/pure/validate.ts`).
- **Ownership check in the API and in api-ctl**: every action takes the signed-in account id; api-ctl refuses users/profiles that do not belong to that account. The partner level exists in the store since 2026-12 (see roadmap item 7) — partner-scoped login roles (a partner admin sees its accounts) are a later extension of this check, not part of v1.
- **Existing scripts**: reused through api-ctl. Interactive prompts `(y/n)` get a non-interactive path; human output stays for the CLI.
- **Secrets**: DoH paths, DoT names and download paths are shown to the owner of the profile only on request (install view), never logged.

## Version 1 features

User (customer):
1. Sign in / sign out (method: see open questions).
2. Account overview: users, profiles, quotas.
3. Add / delete user and profile within quotas.
4. Install view per profile: iPhone download link, Android DoT name, browser DoH address (as `show-profile`); rotate a leaked secret.
5. Own domains: allow / deny / delete at profile, user and account level (as `allow-domain` etc., same 200-rule limit and kids/threat rules).
6. Usage: queries and block % per profile (as `usage`), stats on/off (`set-stats`).

Owner (CLI only in v1): create partner and account and its login, quotas (`set-quota`). Admin app later.

Partner level — **data layer implemented** (2026-12): the store has a `partners` table and a nullable `accounts.partner_id` (null = a direct account); CLI commands `add-partner`, `del-partner` (refuses while accounts are linked), `set-partner`, `show-partners`; `add-account` takes an optional partner. Contact email is unique per partner scope: two accounts under the same partner may share a contact, different partners and direct accounts may not. **Still planned**: the API roles `partner_admin` (a partner admin sees its own accounts) and `account_admin` (a company admin sees its own account) and the partner panel in the UI — every API request stays scoped by role.

## Security

- Sessions: HttpOnly, Secure, SameSite=Strict cookie; CSRF token on changes; CORS only for `https://app.nxd.fi`.
- Session transport: no `Authorization` header and no token in JavaScript — the browser attaches the `nxd_session` cookie to every request automatically. The Angular app sends `withCredentials: true` once in an HTTP interceptor (`app.` and `api.` are different origins but the same site, so `SameSite=Strict` still applies); sign-out is a POST to `/auth/logout`, which deletes the session row and clears the cookie.
- Rate limits per IP and per account (`@fastify/rate-limit`), login attempt limit.
- Logs: no IPs beyond 24 h (same rule as Caddy), no secrets, no domain names of customers.
- Errors: `ExecError` messages embed the child's full argv (e.g. a `sqlite3` call containing customer IPs and domains — `childFailureMessage` in `core/runtime/exec.ts`). The API maps error kinds to its own safe messages and never returns raw `ExecError` text to customers.
- Caddy: `api.` and `app.` only from WireGuard/LAN until opening; then public with the same headers/CSP as the public page.
- Dependencies: lock files committed, `npm audit` in the check routine.

## Repo and deploy

- New folders: `api/`, `clients/user/`, `commands/api/` (`api-ctl.ts`), KI modules `docs/ki/api/` and `docs/ki/clients/user/`.
- Build: `npm ci && npm run build` for both; deploy copies the API build to `/opt/nxd/api`, the app build to `/srv/app`, installs `nxd-api.service` (hardened: `NoNewPrivileges` cannot be used with sudo, so ProtectSystem/PrivateTmp etc. instead) and restarts it. Where the build runs (owner's Mac vs server) is an open question.
- `check`: new rows for the API service and its health endpoint.

## Phases

| Phase | Content | Done when |
|---|---|---|
| 0 | Node install, `nxd-api` user, systemd service, Caddy routes (closed), `/health`, deploy integration | `curl` over WireGuard returns `{"ok":true}`; `check` shows API OK. One-time owner steps on mini before the first deploy: `sudo useradd --system --no-create-home --shell /usr/sbin/nologin nxd-api` and after it `sudo systemctl enable api` (deploy's `restart:api.service` starts it; enable makes it survive reboot) |
| 1 | `api-ctl.ts` with read actions (account, users, profiles, usage) + ownership checks (account-scoped in v1; the `partner_admin`/`account_admin` scoping is a later phase) | CLI test: api-ctl prints JSON, refuses other accounts' ids |
| 2 | Login and sessions | sign in/out works, wrong password limited, session cookie flags verified |
| 3 | Read views in the app (overview, install view, usage) | owner sees own account in the app over WireGuard |
| 4 | Write actions (users, profiles, domains, rotate, stats on/off) through api-ctl | each action verified against the CLI result (`show-*`, `why`) |
| 5 | Hardening, KI and manual, `check` rows | security checklist above ticked, docs synced |

## Open questions for the owner

1. Sign-in method: DECIDED 2026-12-09 — email + password (TOTP later if wanted); magic link and passkeys not chosen.
2. Outgoing email (magic links, password reset, later order confirmations): which provider?
3. Where to build: on the owner's Mac (artifacts deployed) or on the server (Node on the server needed anyway for the API)?
4. Node version source: DECIDED — NodeSource apt for Node 26 LTS on the server (`server/apt/` pin like dnsdist); fnm + repo `.node-version` on the Mac (ts-core Q3–Q6, decided 2026-11-13).

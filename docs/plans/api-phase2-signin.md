# API v1 Phase 2 — Sign-in and Sign-out Guide

Implementer: owner alone. Agent role: review only.
Source: `docs/plans/api-v1.md` phase 2 + security section. Decided 2026-12-09 (email + password, cookie-based sessions).

## Goal

A client signs in with an email and password and receives an `HttpOnly` session cookie. Signing out deletes the session. Account routes reject requests without a valid session (`401`) and block access to another account's data (`403`). Wrong passwords are rate limited.

## Ground Rules

- **Strict typing:** No `any` types and no `unknown` return values. Match the style of the rest of `api/`.
- **Include tests:** Write tests for each step. At the end, `npm run check` must pass.
- **No new runtime dependencies:** Use only Node.js built-in modules (`node:crypto` and `node:sqlite`). `@fastify/rate-limit` and others come in phase 5.
- **No test seams in `api/` code:** Pass test dependencies as function parameters (like `fastify` in routes).
- **One step at a time:** Follow the order below (code + tests -> tests pass -> next step).

## Implementation Order

1. **Auth database** — new directory `api/auth/`, file `api/auth/db.ts`; add `authDb` path to `api/server/config.ts`.
   - Separate SQLite database (not the DNS database): `/var/lib/nxd-api/auth.sqlite`, owned by `nxd-api` (never `root`).
   - Open with `node:sqlite` `DatabaseSync` and create the schema on open. Accept the path as a parameter so tests can use a temporary file (`tmpdir`).
   - Open once when the API service starts (an invalid path crashes startup before `listen`). `auth-ctl` also uses this same `db.ts` file.
   - `logins` table: `email` (lowercase, primary key), `account_id`, `password_hash`, `role` (default `account_admin`), `created_at`.
   - `sessions` table: `token_hash` (primary key), `account_id`, `email`, `created_at`, `expires_at`. `email` links the session to the `logins` row so the role is always fetched fresh (the role is not copied into the session).

2. **Password hashing** — `api/auth/password.ts`.
   - Format: `scrypt$<N>$<r>$<p>$<salt b64>$<hash b64>` using `node:crypto.scrypt` (`N=16384`, `r=8`, `p=1`).
   - Verify with `timingSafeEqual`.

3. **Cookie and session helpers** — `api/auth/session.ts`.
   - Token: `randomBytes(32)` in base64url format for the cookie; store only its SHA-256 hash in the database.
   - Cookie name `nxd_session`, value is the raw token. Exact flags: `HttpOnly; Secure; SameSite=Strict; Path=/api; Max-Age=<seconds>`.
   - Expiration: fixed 30 days (`expires_at` on the row, no sliding extension).
   - Parse the `Cookie` header manually (only one cookie, no plugins).

4. **Admin CLI tool (`auth-ctl`)** — `api/auth-ctl.ts`, always run as the `nxd-api` user (never `root`). Build this before the routes so logins can be created for testing.

   ```
   sudo -u nxd-api /usr/bin/node /opt/nxd/api/auth-ctl.ts add-login <accountId> <email> [role]
   sudo -u nxd-api /usr/bin/node /opt/nxd/api/auth-ctl.ts set-password <email>
   sudo -u nxd-api /usr/bin/node /opt/nxd/api/auth-ctl.ts set-role <email> <role>
   sudo -u nxd-api /usr/bin/node /opt/nxd/api/auth-ctl.ts del-login <email>
   sudo -u nxd-api /usr/bin/node /opt/nxd/api/auth-ctl.ts list-logins
   ```

   - Always read the password from `stdin`, never from command-line arguments. On a TTY, prompt twice (input + confirmation); from piped `stdin`, read one line.
   - `add-login` rejects an existing email (`conflict`); `set-password` rejects an unknown email (`not-found`); `set-role` changes the role; `del-login` also deletes all sessions for that user.
   - Allowed roles: `account_admin`, `partner_admin`, `superadmin` (others return an `invalid` error).
   - Validate `accountId` format (`isValidAccountId`), but do not try to read the DNS database (no access).

5. **Auth routes and schemas** — `api/routes/` + `api/schemas/`, under the same `/api` prefix as the other routes. Implementation order: login, rate limit, logout, session.
   - `POST /api/auth/login` — strict schema `{email, password}`. Success -> `200 {accountId, email, role}` + `Set-Cookie`. Failure -> `401` with one fixed error message whether the email is missing or the password is wrong (run a dummy scrypt check for unknown emails to prevent timing leaks).
   - Login rate limit — in-memory in the API process: per email, 5 failures within 15 min -> `429`; per IP (`request.ip`), 20 failures within 15 min -> `429`. A successful login resets the email counter.
   - `POST /api/auth/logout` — deletes the session row from the database and clears the cookie (`Set-Cookie` with `Max-Age=0`). Always returns `200 {ok:true}`.
   - `GET /api/auth/session` — valid cookie -> `200 {accountId, email, role}`. Missing, forged, or expired -> `401`.

6. **Session guard and wiring** — `api/server/server.ts`.
   - `preHandler` hook for account routes only (`/health` and `/api/auth/*` remain open): read cookie -> compute SHA-256 -> fetch session row -> check `expires_at` (delete row if expired) -> attach `accountId` to the request.
   - If there is no session -> `401`. If `request.params.accountId` does not match the session's `accountId` -> `403`.

   ```ts
   const authDb = openAuthDb(config.authDb);
   fastify.decorate('authDb', authDb);
   // auth routes stay open; account routes get `preHandler: sessionGuard`
   ```

7. **Deployment config (Systemd)** — `server/systemd/api.service.d/api.conf`
   - Add `StateDirectory=nxd-api` so systemd creates `/var/lib/nxd-api` owned by `nxd-api:nxd-api` when the service starts.

8. **Final check** — run `fnm exec --using=.node-version -- npm run check` and verify everything passes.

## Done Means

- `auth-ctl list-logins` prints logins; `add-login` / `set-password` / `del-login` modify them; passwords never appear in arguments or output.
- `POST /api/auth/login` with valid credentials -> `200`, JSON response, `Set-Cookie: nxd_session=…; HttpOnly; Secure; SameSite=Strict; Path=/api; Max-Age=…`; a row appears in the `sessions` table (token stored only as a hash).
- Wrong password and unknown email -> identical `401`; after 5 failures, the email gets `429` for 15 minutes.
- `GET /api/auth/session` with cookie -> `200`; without cookie, with forged token, or expired -> `401`.
- `POST /api/auth/logout` -> session row is deleted and cookie is cleared; a second logout still returns `200`.
- `GET /api/accounts/<own id>` with cookie -> `200`; without -> `401`; with another account's session -> `403`.
- `GET /api/health` still responds without a session.
- Tests cover all of the above against a temporary `auth.sqlite` file (`tmpdir` + `DatabaseSync`); route tests pass cookies via `app.inject`.
- `fnm exec --using=.node-version -- npm run check` passes.

## Constraints and Security

- Auth never calls `api-ctl` and never touches the DNS database.
- The auth database belongs to the `nxd-api` user — nothing runs this as `root`.
- Never log passwords, tokens, or cookie values. Keep credentials in the request body, never in URL parameters.
- Raw error text never reaches the client (`api/server/handlers.ts`).
- The `Secure` flag means a plain HTTP browser will not store the cookie — this is expected (HTTPS via Caddy in production). Test with `curl` or `app.inject` tests at this stage.
- CSRF: `SameSite=Strict` is enough for login right now. A double-submit token comes later with write routes (phase 4).
- TOTP and email password reset are out of scope for this phase (`set-password` serves as reset).
- Multiple concurrent sessions per user are allowed (phone + computer); `del-login` deletes all of them.

## Existing Tools

- `node:sqlite` `DatabaseSync` (`core/store/`).
- `node:crypto` — `scrypt`/`scryptSync`, `randomBytes`, `createHash('sha256')`, `timingSafeEqual`.
- Route and schema style — `api/routes/*.ts` + `api/schemas/*.ts`; error types — `NxdError` (`core/runtime/errors.ts`) and `api/server/handlers.ts`.
- Validation helpers — `isValidAccountId`, `isValidName`, etc. (`core/pure/validate.ts`).
- Test examples — `tests/api/routes/*.test.ts` (`app.inject` style) and `tests/commands/api/api-ctl.test.ts`.

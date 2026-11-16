// core/pihole/api.ts — Pi-hole REST client (v6 API on 127.0.0.1:8080),
// porting dns/scripts/lib/pihole-client.sh: /auth session login with the
// password from data/pihole-api.pass, the sid header on every call,
// /groups lookup, DELETE-then-POST /clients, /auth logout. fetch
// replaces curl+jq (ts-core plan Q9): the password travels only in the
// request body — never argv or env (core/runtime/exec.ts contract).
import type { ServerContext } from '../runtime/context.ts';

import { readIfExists } from '../runtime/fsx.ts';

const API = 'http://127.0.0.1:8080/api'; // pihole-client.sh:7

// Minimal fetch surface — tests inject a fake; global fetch satisfies it
// (same pattern as update-check.ts UpdateFetch).
export interface PiResponse {
  json(): Promise<unknown>;
  ok: boolean;
  status: number;
}

export interface PiFetchInit {
  body?: string;
  headers?: Record<string, string>;
  method?: string;
  redirect?: 'manual'; // curl has no -L: never follow a redirect
}

export interface PiFetch {
  (url: string, init?: PiFetchInit): Promise<PiResponse>;
}

export interface PiApi {
  addClient(ip: string, group: string, comment: string): Promise<void>;
  close(): Promise<void>;
  delClient(ip: string): Promise<void>;
  search(domain: string): Promise<unknown>;
}

export const piApi = (ctx: ServerContext, fetchFn: PiFetch = fetch): PiApi => {
  // pihole-client.sh:13 — PW=$(cat "$PASSFILE"): $( ) strips trailing
  // newlines; a missing file reads as '' (the cat diagnostic itself is
  // not reproduced — plan Limits).
  const password = (readIfExists(ctx.piholeApiPass) ?? '').replace(/\n+$/, '');

  // undefined = no login attempt yet; '' = the last attempt failed (the
  // next call retries, like bash's per-invocation pihole-client.sh);
  // a live sid is reused for the whole run.
  let sid: string | undefined;

  const login = async (): Promise<string> => {
    try {
      const res = await fetchFn(`${API}/auth`, {
        body: JSON.stringify({ password }),
        headers: { 'Content-Type': 'application/json' },
        method: 'POST',
        redirect: 'manual',
      });
      const json = (await res.json()) as { session?: { sid?: unknown } };
      const s = json.session?.sid;
      return typeof s === 'string' ? s : typeof s === 'number' ? String(s) : '';
    } catch {
      return '';
    }
  };

  const ensureSid = async (): Promise<string> => {
    if (sid === undefined || sid === '') {
      sid = await login();
    }
    return sid;
  };

  const addClient = async (
    ip: string,
    group: string,
    comment: string,
  ): Promise<void> => {
    // pihole-client.sh:11 — ip is validated BEFORE the login
    if (!/^[0-9.]+$/.test(ip)) {
      throw new Error('bad ip');
    }
    const session = await ensureSid();
    if (session === '') {
      throw new Error('Pi-hole API login failed');
    }
    // pihole-client.sh:25 — group is validated AFTER the login
    if (!/^[A-Za-z0-9-]+$/.test(group)) {
      throw new Error('bad group');
    }
    // pihole-client.sh:26-28 — first group whose name matches; a curl
    // failure, a non-JSON body and a missing group all land on the same
    // 'group not found' message
    let gid: unknown;
    try {
      const res = await fetchFn(`${API}/groups`, {
        headers: { sid: session },
        redirect: 'manual',
      });
      const json = (await res.json()) as { groups?: unknown };
      const list = Array.isArray(json.groups) ? json.groups : [];
      const hit = list.find((g) => (g as { name?: unknown }).name === group) as
        { id?: unknown } | undefined;
      gid = hit?.id;
    } catch {
      gid = undefined;
    }
    if (gid === undefined || gid === null) {
      throw new Error(`group not found: ${group}`);
    }
    // pihole-client.sh:29 — DELETE the existing client, every failure
    // ignored (|| true)
    try {
      await fetchFn(`${API}/clients/${ip}`, {
        headers: { sid: session },
        method: 'DELETE',
        redirect: 'manual',
      });
    } catch {
      /* || true */
    }
    // pihole-client.sh:30-35 — POST the new client; a connection failure
    // is curl's http_code 000, any other status is reported verbatim
    let res: PiResponse;
    try {
      res = await fetchFn(`${API}/clients`, {
        body: JSON.stringify({
          client: ip,
          comment,
          groups: [gid],
          name: comment,
        }),
        headers: { 'Content-Type': 'application/json', sid: session },
        method: 'POST',
        redirect: 'manual',
      });
    } catch {
      throw new Error('Pi-hole API error (HTTP 000)');
    }
    if (res.status !== 200 && res.status !== 201) {
      throw new Error(`Pi-hole API error (HTTP ${res.status})`);
    }
  };

  const delClient = async (ip: string): Promise<void> => {
    // pihole-client.sh:11,37-39 — ip validated before the login; the
    // DELETE ignores every failure (|| true)
    if (!/^[0-9.]+$/.test(ip)) {
      throw new Error('bad ip');
    }
    const session = await ensureSid();
    if (session === '') {
      throw new Error('Pi-hole API login failed');
    }
    try {
      await fetchFn(`${API}/clients/${ip}`, {
        headers: { sid: session },
        method: 'DELETE',
        redirect: 'manual',
      });
    } catch {
      /* || true */
    }
  };

  // why.sh:38 — GET /search/<domain>?partial=false with the sid; the
  // login failure is the script's exit-1 error, a failed or unparseable
  // response reads like curl's empty body (every pick prints '-').
  const search = async (domain: string): Promise<unknown> => {
    const session = await ensureSid();
    if (session === '') {
      throw new Error('Pi-hole API login failed');
    }
    try {
      const res = await fetchFn(`${API}/search/${domain}?partial=false`, {
        headers: { sid: session },
        redirect: 'manual',
      });
      return await res.json();
    } catch {
      return null;
    }
  };

  // pihole-client.sh:19 — the EXIT trap: DELETE /auth, every failure
  // ignored; never throws
  const close = async (): Promise<void> => {
    const session = sid;
    sid = undefined;
    if (session === undefined || session === '') {
      return;
    }
    try {
      await fetchFn(`${API}/auth`, {
        headers: { sid: session },
        method: 'DELETE',
        redirect: 'manual',
      });
    } catch {
      /* trap ignores everything */
    }
  };

  return { addClient, close, delClient, search };
};

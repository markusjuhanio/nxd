#!/usr/bin/env node
// ovh-dyn.ts — 5-minute DynHost updater (ports ovh-dyn.sh): reports the
// current public IP to OVH DynHost for dns.nxd.fi, writes the bare
// response to /var/log/ovh-dyn.log (check-all.sh reads it) and logs
// changes plus failures to the journal with router/internet/dns probes.
import { writeFileSync } from 'node:fs';

import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import { bin } from '../../../core/runtime/bin.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { parseEnvFile } from '../../../core/runtime/config.ts';
import { run } from '../../../core/runtime/exec.ts';
import { readIfExists } from '../../../core/runtime/fsx.ts';

// minimal fetch surface — tests inject a fake; global fetch satisfies it
export interface DynFetch {
  (
    url: string,
    init?: {
      headers?: Record<string, string>;
      redirect?: 'manual';
      signal?: AbortSignal;
    },
  ): Promise<{ text(): Promise<string> }>;
}

// ovh-dyn.sh:7,17 — the curl exit code becomes a fetch tag: 'ok' got a
// response (any HTTP status, curl -s parity), 'timeout' the 20 s abort
// fired, else the system error code (ENOTFOUND, ECONNREFUSED, …) or
// 'error'.
const fetchTag = (err: unknown): string => {
  if (typeof err === 'object' && err !== null) {
    const e = err as { cause?: { code?: unknown }; name?: unknown };
    if (e.name === 'TimeoutError') {
      return 'timeout';
    }
    if (typeof e.cause?.code === 'string') {
      return e.cause.code;
    }
  }
  return 'error';
};

// ovh-dyn.sh:16 — ip route | awk '/^default/ { print $3; exit }'
const defaultGateway = async (ctx: ServerContext): Promise<string> => {
  try {
    const r = await run([bin.ip, 'route'], {
      allowFail: true,
      runner: ctx.runner,
    });
    for (const line of r.stdout.split('\n')) {
      if (line.startsWith('default')) {
        return line.trim().split(/\s+/)[2] ?? '';
      }
    }
  } catch {
    /* spawn failure → '' like bash's empty GW */
  }
  return '';
};

// ovh-dyn.sh:11 — ok(): run the probe with output discarded; exit 0 →
// 'ok', anything else (incl. a spawn failure) → 'fail'.
const probe = async (ctx: ServerContext, argv: string[]): Promise<string> => {
  try {
    const r = await run(argv, {
      allowFail: true,
      runner: ctx.runner,
      stderr: 'ignore',
      stdout: 'ignore',
    });
    return r.code === 0 ? 'ok' : 'fail';
  } catch {
    return 'fail';
  }
};

// ovh-dyn.sh:14,17 — logger -t ovh-dyn <msg>: unchecked in bash, any
// failure is ignored.
const journal = async (ctx: ServerContext, msg: string): Promise<void> => {
  try {
    await run([bin.logger, '-t', 'ovh-dyn', msg], {
      allowFail: true,
      runner: ctx.runner,
    });
  } catch {
    /* bash parity: unchecked command */
  }
};

export const updateDynHost = async (
  ctx: ServerContext,
  io: Io,
  fetchFn: DynFetch = fetch,
): Promise<number> => {
  // ovh-dyn.sh:4 — . /etc/ovh-dynhost.env; a missing file leaves the
  // credentials empty like bash's unset vars (the OVH call then fails).
  const env = parseEnvFile(readIfExists(ctx.ovhDynhostEnv) ?? '');
  const login = env.DYNHOST_LOGIN ?? '';
  const password = env.DYNHOST_PASSWORD ?? '';

  // ovh-dyn.sh:5-7 — curl -s -m 20 -K - with `user = "login:password"` on
  // stdin becomes an Authorization header here: credentials never reach
  // argv or env (there is no child at all). -m 20 → AbortSignal.timeout,
  // no -L → redirect 'manual', -s → any HTTP status still yields the body.
  // HOST stays hard-coded until the per-host settings (ts-core.md:117).
  const url =
    'https://www.ovh.com/nic/update?system=dyndns&hostname=dns.nxd.fi';
  let resText = '';
  let tag = 'ok';
  try {
    const res = await fetchFn(url, {
      headers: {
        authorization: `Basic ${Buffer.from(`${login}:${password}`).toString('base64')}`,
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(20000),
    });
    // $( ) parity: trailing newlines stripped, interior kept
    resText = (await res.text()).replace(/\n+$/, '');
  } catch (err) {
    tag = fetchTag(err);
  }

  // ovh-dyn.sh:8 — unchecked `>` redirect: a write failure is ignored
  // and the run continues.
  try {
    writeFileSync(ctx.ovhDynLog, `${resText}\n`);
  } catch {
    /* bash parity */
  }

  // ovh-dyn.sh:12-19 — nochg: silent; good: journal the response; anything
  // else: journal the response plus the router/internet/dns probes.
  if (resText.startsWith('good')) {
    await journal(ctx, resText);
  } else if (!resText.startsWith('nochg')) {
    const gw = await defaultGateway(ctx);
    const router = await probe(ctx, [bin.ping, '-c1', '-W3', gw]);
    const internet = await probe(ctx, [bin.ping, '-c1', '-W3', '1.1.1.1']);
    const dns = await probe(ctx, [bin.getent, 'hosts', 'www.ovh.com']);
    await journal(
      ctx,
      `${resText === '' ? 'no response' : resText} · fetch ${tag} · router ${router} · internet ${internet} · dns ${dns}`,
    );
  }

  // ovh-dyn.sh:20-23 — the ok line prints only on a tty ([ -t 1 ]; cron
  // has none and stays silent); anything else fails with exit 1.
  if (resText.startsWith('good') || resText.startsWith('nochg')) {
    if (io.tty === true) {
      io.out.write(`ovh dynhost ok: ${resText}\n`);
    }
    return 0;
  }
  io.err.write(
    `ovh dynhost failed: ${resText === '' ? 'no response' : resText}\n`,
  );
  return 1;
};

export const main = (ctx: ServerContext, _args: string[], io: Io) => {
  return updateDynHost(ctx, io);
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}

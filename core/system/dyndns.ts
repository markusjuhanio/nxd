// core/system/dyndns.ts — 5-minute DynHost updater: reports the
// current public IP to OVH DynHost for dns.nxd.fi and the nxd.fi
// root, writes one labeled line per name to /var/log/ovh-dyn.log
// (check-all reads it) and logs changes plus failures to the journal
// with router/internet/dns probes.
import { writeFileSync } from 'node:fs';

import type { ServerContext } from '../runtime/context.ts';

import { programPaths } from '../runtime/bin.ts';
import { parseEnvironmentFile } from '../runtime/config.ts';
import { NxdError } from '../runtime/errors.ts';
import { run } from '../runtime/exec.ts';
import { readIfExists } from '../runtime/fsx.ts';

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

// failure classification as a fetch tag: 'ok' got a response (any
// HTTP status), 'timeout' the 20 s abort fired, else the system error
// code (ENOTFOUND, ECONNREFUSED, …) or 'error'.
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

// the default gateway from `ip route`; '' when there is no default
// route or the probe fails — the caller passes it to ping as an
// empty argument
const defaultGateway = async (ctx: ServerContext): Promise<string> => {
  try {
    const r = await run([programPaths.ip, 'route'], {
      allowFail: true,
      runner: ctx.dependencies.runner,
    });
    for (const line of r.stdout.split('\n')) {
      if (line.startsWith('default')) {
        return line.trim().split(/\s+/)[2] ?? '';
      }
    }
  } catch {
    /* spawn failure → '' */
  }
  return '';
};

// ok(): run the probe with output discarded; exit 0 →
// 'ok', anything else (incl. a spawn failure) → 'fail'.
const probe = async (ctx: ServerContext, argv: string[]): Promise<string> => {
  try {
    const r = await run(argv, {
      allowFail: true,
      runner: ctx.dependencies.runner,
      stderr: 'ignore',
      stdout: 'ignore',
    });
    return r.code === 0 ? 'ok' : 'fail';
  } catch {
    return 'fail';
  }
};

// logger -t ovh-dyn <msg>: unchecked, any failure is ignored.
const journal = async (ctx: ServerContext, msg: string): Promise<void> => {
  try {
    await run([programPaths.logger, '-t', 'ovh-dyn', msg], {
      allowFail: true,
      runner: ctx.dependencies.runner,
    });
  } catch {
    /* unchecked command */
  }
};

// Returns the labeled `<hostname> <response>` lines joined with
// ' · '; the command prints the tty ok line. Any target that answers
// non-good/nochg throws NxdError after the journal/probe work —
// runMain prints `ovh dynhost failed: …` to stderr and exits 1.
export const updateDynHost = async (ctx: ServerContext): Promise<string> => {
  // /etc/ovh-dynhost.env; a missing file leaves the credentials
  // empty (the OVH call then fails). One DynHost login covers both
  // names.
  const env = parseEnvironmentFile(readIfExists(ctx.ovhDynhostEnv) ?? '');
  const login = env.DYNHOST_LOGIN ?? '';
  const password = env.DYNHOST_PASSWORD ?? '';
  const targets = ['dns.nxd.fi', 'nxd.fi'];

  // the credentials go in an in-process Authorization header: they
  // never reach argv or env (there is no child at all). 20 s timeout,
  // redirects are not followed, any HTTP status still yields the body.
  const fetchFn = ctx.dependencies.dynamicDnsFetch ?? fetch;
  const results: { hostname: string; response: string; tag: string }[] = [];
  for (const hostname of targets) {
    const url = `https://www.ovh.com/nic/update?system=dyndns&hostname=${hostname}`;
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
      // trailing newlines stripped, interior kept
      resText = (await res.text()).replace(/\n+$/, '');
    } catch (err) {
      tag = fetchTag(err);
    }
    results.push({ hostname, response: resText, tag });
  }

  // one labeled line per target: `<hostname> <response>`; an empty
  // response becomes 'no response'.
  const line = (r: { hostname: string; response: string }): string =>
    `${r.hostname} ${r.response === '' ? 'no response' : r.response}`;
  const failed = results.filter(
    (r) => !r.response.startsWith('good') && !r.response.startsWith('nochg'),
  );

  // a write failure is ignored and the run continues.
  try {
    writeFileSync(ctx.ovhDynLog, `${results.map(line).join('\n')}\n`);
  } catch {
    /* unchecked write */
  }

  // good: journal the labeled line; nochg: silent; failures: one
  // journal line per failed target, after the router/internet/dns
  // probes run once for the whole run.
  for (const r of results) {
    if (r.response.startsWith('good')) {
      await journal(ctx, line(r));
    }
  }
  if (failed.length > 0) {
    const gw = await defaultGateway(ctx);
    const router = await probe(ctx, [programPaths.ping, '-c1', '-W3', gw]);
    const internet = await probe(ctx, [
      programPaths.ping,
      '-c1',
      '-W3',
      '1.1.1.1',
    ]);
    const dns = await probe(ctx, [programPaths.getent, 'hosts', 'www.ovh.com']);
    for (const r of failed) {
      await journal(
        ctx,
        `${line(r)} · fetch ${r.tag} · router ${router} · internet ${internet} · dns ${dns}`,
      );
    }
  }

  // good/nochg on both targets succeed (the command prints the ok
  // line on a tty; cron has none and stays silent); any failure exits
  // 1 with the failed targets' lines.
  if (failed.length === 0) {
    return results.map(line).join(' · ');
  }
  throw new NxdError(
    'failed',
    `ovh dynhost failed: ${failed.map(line).join(' · ')}`,
  );
};

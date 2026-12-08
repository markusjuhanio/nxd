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
export interface DynamicDnsFetch {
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
const classifyFetchError = (error: unknown): string => {
  if (typeof error === 'object' && error !== null) {
    const errorObject = error as {
      cause?: { code?: unknown };
      name?: unknown;
    };
    if (errorObject.name === 'TimeoutError') {
      return 'timeout';
    }
    if (typeof errorObject.cause?.code === 'string') {
      return errorObject.cause.code;
    }
  }
  return 'error';
};

// the default gateway from `ip route`; '' when there is no default
// route or the probe fails — the caller passes it to ping as an
// empty argument
const readDefaultGateway = async (context: ServerContext): Promise<string> => {
  try {
    const result = await run([programPaths.ip, 'route'], {
      allowFail: true,
      runner: context.dependencies.runner,
    });
    for (const line of result.stdout.split('\n')) {
      if (line.startsWith('default')) {
        return line.trim().split(/\s+/)[2] ?? '';
      }
    }
  } catch {
    /* spawn failure → '' */
  }
  return '';
};

// run the probe with output discarded; exit 0 → 'ok', anything else
// (incl. a spawn failure) → 'fail'.
const runSilentProbe = async (
  context: ServerContext,
  argv: string[],
): Promise<string> => {
  try {
    const result = await run(argv, {
      allowFail: true,
      runner: context.dependencies.runner,
      stderr: 'ignore',
      stdout: 'ignore',
    });
    return result.code === 0 ? 'ok' : 'fail';
  } catch {
    return 'fail';
  }
};

// logger -t ovh-dyn <msg>: unchecked, any failure is ignored.
const writeJournalEntry = async (
  context: ServerContext,
  message: string,
): Promise<void> => {
  try {
    await run([programPaths.logger, '-t', 'ovh-dyn', message], {
      allowFail: true,
      runner: context.dependencies.runner,
    });
  } catch {
    /* unchecked command */
  }
};

// Returns the labeled `<hostname> <response>` lines joined with
// ' · '; the command prints the tty ok line. Any target that answers
// non-good/nochg throws NxdError after the journal/probe work —
// runMain prints `ovh dynhost failed: …` to stderr and exits 1.
export const updateDynHost = async (
  context: ServerContext,
): Promise<string> => {
  // /etc/ovh-dynhost.env; a missing file leaves the credentials
  // empty (the OVH call then fails). One DynHost login covers both
  // names.
  const env = parseEnvironmentFile(readIfExists(context.ovhDynhostEnv) ?? '');
  const login = env.DYNHOST_LOGIN ?? '';
  const password = env.DYNHOST_PASSWORD ?? '';
  const targets = ['dns.nxd.fi', 'nxd.fi'];

  // the credentials go in an in-process Authorization header — they
  // never reach argv or env (there is no child at all). 20 s timeout,
  // no redirects, any HTTP status still yields the body.
  const fetcher = context.dependencies.dynamicDnsFetch ?? fetch;
  const results: { hostname: string; response: string; tag: string }[] = [];
  for (const hostname of targets) {
    const url = `https://www.ovh.com/nic/update?system=dyndns&hostname=${hostname}`;
    let responseText = '';
    let tag = 'ok';
    try {
      const response = await fetcher(url, {
        headers: {
          authorization: `Basic ${Buffer.from(`${login}:${password}`).toString('base64')}`,
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(20000),
      });
      // trailing newlines stripped, interior kept
      responseText = (await response.text()).replace(/\n+$/, '');
    } catch (error) {
      tag = classifyFetchError(error);
    }
    results.push({ hostname, response: responseText, tag });
  }

  // one labeled line per target: `<hostname> <response>`; an empty
  // response becomes 'no response'.
  const formatResultLine = (result: {
    hostname: string;
    response: string;
  }): string =>
    `${result.hostname} ${result.response === '' ? 'no response' : result.response}`;
  const failed = results.filter(
    (result) =>
      !result.response.startsWith('good') &&
      !result.response.startsWith('nochg'),
  );

  // a write failure is ignored and the run continues.
  try {
    writeFileSync(
      context.ovhDynLog,
      `${results.map(formatResultLine).join('\n')}\n`,
    );
  } catch {
    /* unchecked write */
  }

  // good: journal the labeled line; nochg: silent; failures: one
  // journal line per failed target, with the probe results.
  for (const result of results) {
    if (result.response.startsWith('good')) {
      await writeJournalEntry(context, formatResultLine(result));
    }
  }
  if (failed.length > 0) {
    const gateway = await readDefaultGateway(context);
    const router = await runSilentProbe(context, [
      programPaths.ping,
      '-c1',
      '-W3',
      gateway,
    ]);
    const internet = await runSilentProbe(context, [
      programPaths.ping,
      '-c1',
      '-W3',
      '1.1.1.1',
    ]);
    const dns = await runSilentProbe(context, [
      programPaths.getent,
      'hosts',
      'www.ovh.com',
    ]);
    for (const result of failed) {
      await writeJournalEntry(
        context,
        `${formatResultLine(result)} · fetch ${result.tag} · router ${router} · internet ${internet} · dns ${dns}`,
      );
    }
  }

  // good/nochg on both targets succeed (the command prints the ok
  // line on a tty; cron has none and stays silent); any failure exits
  // 1 with the failed targets' lines.
  if (failed.length === 0) {
    return results.map(formatResultLine).join(' · ');
  }
  throw new NxdError(
    'failed',
    `ovh dynhost failed: ${failed.map(formatResultLine).join(' · ')}`,
  );
};

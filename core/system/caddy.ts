// core/system/caddy.ts — rebuild Caddy with the ovh and layer4
// plugins via xcaddy and swap the binary safely: caddy.prev backup,
// restored when the new binary fails to stay active.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { gunzipSync } from 'node:zlib';

import type { ServerContext } from '../runtime/context.ts';

import { compareStrings } from '../pure/format.ts';
import { programPaths } from '../runtime/bin.ts';
import { caddyEnvironment } from '../runtime/config.ts';
import { NxdError } from '../runtime/errors.ts';
import { run } from '../runtime/exec.ts';
import { readIfExists } from '../runtime/fsx.ts';

// a version probe masks failure entirely (non-zero AND spawn error):
// try/catch → '' plus allowFail; trailing newlines stripped, interior
// kept. Same pattern as readInstalledCaddyVersion in updates.ts.
const readVersionOutput = async (
  context: ServerContext,
  path: string,
): Promise<string> => {
  try {
    const result = await run([path, 'version'], {
      allowFail: true,
      runner: context.dependencies.runner,
    });
    return result.stdout.replace(/\n+$/, '');
  } catch {
    return '';
  }
};

// emit carries the message lines ('err' is the restore notice); the
// module-missing failures throw NxdError instead so runMain prints
// them once. A failed child propagates ExecError — runMain exits the
// child's own code and prints its line.
export const updateCaddy = async (
  context: ServerContext,
  options: {
    buildOnly: boolean;
    emit: (line: string, stream: 'out' | 'err') => void;
  },
): Promise<'built' | 'installed' | 'failed'> => {
  const { buildOnly, emit } = options;
  // temp workdir, removed on every exit path
  const workDirectory = mkdtempSync(join(tmpdir(), 'nxd-caddy-'));
  try {
    const built = join(workDirectory, 'caddy');

    emit(
      `old version: ${await readVersionOutput(context, programPaths.caddy)}`,
      'out',
    );

    // GOMAXPROCS=2 xcaddy build; the PATH addition is scoped to this
    // child — xcaddy's `go` lookup is the only PATH consumer, every
    // other argv[0] is absolute
    await run(
      [
        programPaths.xcaddy,
        'build',
        '--with',
        'github.com/caddy-dns/ovh',
        '--with',
        'github.com/mholt/caddy-l4',
        '--output',
        built,
      ],
      {
        env: {
          GOMAXPROCS: '2',
          PATH: `${process.env.PATH ?? ''}:/usr/local/go/bin:/home/markus/go/bin`,
        },
        runner: context.dependencies.runner,
        stdout: 'inherit',
      },
    );

    // a failing list-modules is fatal (no allowFail); the module
    // check is a substring match
    const moduleList = (
      await run([built, 'list-modules'], {
        runner: context.dependencies.runner,
      })
    ).stdout;
    if (!moduleList.includes('ovh')) {
      throw new NxdError('failed', 'ovh module missing');
    }
    if (!moduleList.includes('layer4')) {
      throw new NxdError('failed', 'layer4 module missing');
    }

    emit(`new version: ${await readVersionOutput(context, built)}`, 'out');
    if (buildOnly) {
      emit('build ok, not installed', 'out');
      return 'built';
    }

    // validate with the shared service env (caddyEnvironment)
    await run([built, 'validate', '--config', context.caddyfile], {
      env: caddyEnvironment(context),
      runner: context.dependencies.runner,
      stdout: 'inherit',
    });

    // chown logs, back up the binary, stop, install, start
    await run([programPaths.chown, '-R', 'caddy:caddy', context.caddyLogDir], {
      runner: context.dependencies.runner,
    });
    await run(
      [programPaths.cp, programPaths.caddy, `${programPaths.caddy}.prev`],
      {
        runner: context.dependencies.runner,
      },
    );
    await run([programPaths.systemctl, 'stop', 'caddy'], {
      runner: context.dependencies.runner,
    });
    await run([programPaths.install, '-m', '755', built, programPaths.caddy], {
      runner: context.dependencies.runner,
    });
    await run([programPaths.systemctl, 'start', 'caddy'], {
      runner: context.dependencies.runner,
    });

    // the new binary gets 3 s to come up
    await setTimeout(3000);

    // a spawn failure counts as inactive → the restore path below
    let active = false;
    try {
      const result = await run(
        [programPaths.systemctl, 'is-active', '--quiet', 'caddy'],
        {
          allowFail: true,
          runner: context.dependencies.runner,
        },
      );
      active = result.code === 0;
    } catch {
      active = false;
    }
    if (active) {
      emit(
        `ok: Caddy running, version ${await readVersionOutput(context, programPaths.caddy)}`,
        'out',
      );
      return 'installed';
    }

    // restore caddy.prev; a failing restore throws ExecError →
    // runMain exits the child's own code
    emit('Caddy failed to start, restoring previous binary', 'err');
    await run(
      [
        programPaths.install,
        '-m',
        '755',
        `${programPaths.caddy}.prev`,
        programPaths.caddy,
      ],
      {
        runner: context.dependencies.runner,
      },
    );
    await run([programPaths.systemctl, 'start', 'caddy'], {
      runner: context.dependencies.runner,
    });
    return 'failed';
  } finally {
    rmSync(workDirectory, { force: true, recursive: true });
  }
};

// The caddy log window: rotated files gunzip'd in glob order, then
// the live log; only lines with "ts":N >= sinceSeconds survive. Lines
// stay raw — consumers do their own field extraction.
export const readCaddyLogLinesSince = (
  context: ServerContext,
  sinceSeconds: number,
): string[] => {
  const lines: string[] = [];
  const pushText = (text: string) => {
    for (const line of text.split('\n')) {
      const match = /"ts":([0-9]+)/.exec(line);
      if (match !== null && Number(match[1]) >= sinceSeconds) {
        lines.push(line);
      }
    }
  };

  let names: string[];
  try {
    names = readdirSync(context.caddyLogDir);
  } catch {
    names = [];
  }

  for (const name of names
    .filter((name) => /^access-.*\.log\.gz$/.test(name))
    .sort(compareStrings)) {
    let fileBuffer: Buffer;
    try {
      fileBuffer = readFileSync(join(context.caddyLogDir, name));
    } catch {
      continue; // a vanishing file is skipped silently
    }
    try {
      fileBuffer = gunzipSync(fileBuffer);
    } catch {
      // non-gzip content passes through unchanged
    }
    pushText(fileBuffer.toString('utf8'));
  }

  const currentLogText = readIfExists(join(context.caddyLogDir, 'access.log'));
  if (currentLogText !== null) {
    pushText(currentLogText);
  }
  return lines;
};

// One JSON.parse per caddy access-log line — the fields the reports extract
// (server/caddy/Caddyfile `format json`). A field is null when absent or
// mistyped. Malformed JSON yields all-null fields.
export interface CaddyLogEntry {
  duration: number | null;
  method: string | null;
  remoteIp: string | null;
  status: number | null;
  ts: number | null;
  uri: string | null;
}

export const parseCaddyLogEntry = (line: string): CaddyLogEntry => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    parsed = null;
  }
  const asObject = (value: unknown): Record<string, unknown> =>
    value !== null && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const entryObject = asObject(parsed);
  const request = asObject(entryObject['request']);
  const numberOrNull = (value: unknown): number | null =>
    typeof value === 'number' ? value : null;
  const stringOrNull = (value: unknown): string | null =>
    typeof value === 'string' ? value : null;
  return {
    duration: numberOrNull(entryObject['duration']),
    method: stringOrNull(request['method']),
    remoteIp: stringOrNull(request['remote_ip']),
    status: numberOrNull(entryObject['status']),
    ts: numberOrNull(entryObject['ts']),
    uri: stringOrNull(request['uri']),
  };
};

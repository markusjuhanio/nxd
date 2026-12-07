// core/system/caddy.ts — rebuild Caddy with the ovh and layer4
// plugins via xcaddy, and swap the binary safely. --build-only stops
// after the module check; the swap backs up to caddy.prev and
// restores it when the new binary fails to stay active.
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
// kept. Same pattern as caddyCur in updates.ts.
const versionProbe = async (
  ctx: ServerContext,
  path: string,
): Promise<string> => {
  try {
    const r = await run([path, 'version'], {
      allowFail: true,
      runner: ctx.dependencies.runner,
    });
    return r.stdout.replace(/\n+$/, '');
  } catch {
    return '';
  }
};

// emit carries the message lines ('err' is the restore notice); the
// module-missing failures throw NxdError instead so runMain prints
// them once. A failed child propagates ExecError — runMain exits the
// child's own code and prints its line.
export const updateCaddy = async (
  ctx: ServerContext,
  opts: {
    buildOnly: boolean;
    emit: (line: string, stream: 'out' | 'err') => void;
  },
): Promise<'built' | 'installed' | 'failed'> => {
  const { buildOnly, emit } = opts;
  // temp workdir, removed on every exit path
  const work = mkdtempSync(join(tmpdir(), 'nxd-caddy-'));
  try {
    const built = join(work, 'caddy');

    emit(`old version: ${await versionProbe(ctx, programPaths.caddy)}`, 'out');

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
        runner: ctx.dependencies.runner,
        stdout: 'inherit',
      },
    );

    // a failing list-modules is fatal (no allowFail); the module
    // check is a substring match
    const mods = (
      await run([built, 'list-modules'], { runner: ctx.dependencies.runner })
    ).stdout;
    if (!mods.includes('ovh')) {
      throw new NxdError('failed', 'ovh module missing');
    }
    if (!mods.includes('layer4')) {
      throw new NxdError('failed', 'layer4 module missing');
    }

    emit(`new version: ${await versionProbe(ctx, built)}`, 'out');
    if (buildOnly) {
      emit('build ok, not installed', 'out');
      return 'built';
    }

    // validate with the shared service env (caddyEnvironment)
    await run([built, 'validate', '--config', ctx.caddyfile], {
      env: caddyEnvironment(ctx),
      runner: ctx.dependencies.runner,
      stdout: 'inherit',
    });

    // chown logs, back up the binary, stop, install, start
    await run([programPaths.chown, '-R', 'caddy:caddy', ctx.caddyLogDir], {
      runner: ctx.dependencies.runner,
    });
    await run(
      [programPaths.cp, programPaths.caddy, `${programPaths.caddy}.prev`],
      {
        runner: ctx.dependencies.runner,
      },
    );
    await run([programPaths.systemctl, 'stop', 'caddy'], {
      runner: ctx.dependencies.runner,
    });
    await run([programPaths.install, '-m', '755', built, programPaths.caddy], {
      runner: ctx.dependencies.runner,
    });
    await run([programPaths.systemctl, 'start', 'caddy'], {
      runner: ctx.dependencies.runner,
    });

    // the new binary gets 3 s to come up
    await setTimeout(3000);

    // a spawn failure counts as inactive → the restore path below
    let active = false;
    try {
      const r = await run(
        [programPaths.systemctl, 'is-active', '--quiet', 'caddy'],
        {
          allowFail: true,
          runner: ctx.dependencies.runner,
        },
      );
      active = r.code === 0;
    } catch {
      active = false;
    }
    if (active) {
      emit(
        `ok: Caddy running, version ${await versionProbe(ctx, programPaths.caddy)}`,
        'out',
      );
      return 'installed';
    }

    // restore caddy.prev; a failing restore command throws ExecError
    // → its own exit code via runMain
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
        runner: ctx.dependencies.runner,
      },
    );
    await run([programPaths.systemctl, 'start', 'caddy'], {
      runner: ctx.dependencies.runner,
    });
    return 'failed';
  } finally {
    rmSync(work, { force: true, recursive: true });
  }
};

// The caddy log window: rotated files gunzip'd in glob order first,
// then the live log; only lines with "ts":N >= sinceSec survive. The
// lines stay raw — consumers apply their own greps and field
// extraction.
export const caddyLogSince = (
  ctx: ServerContext,
  sinceSec: number,
): string[] => {
  const lines: string[] = [];
  const pushText = (text: string) => {
    for (const line of text.split('\n')) {
      const m = /"ts":([0-9]+)/.exec(line);
      if (m !== null && Number(m[1]) >= sinceSec) {
        lines.push(line);
      }
    }
  };

  let names: string[];
  try {
    names = readdirSync(ctx.caddyLogDir);
  } catch {
    names = [];
  }

  for (const name of names
    .filter((n) => /^access-.*\.log\.gz$/.test(n))
    .sort(compareStrings)) {
    let buf: Buffer;
    try {
      buf = readFileSync(join(ctx.caddyLogDir, name));
    } catch {
      continue; // a vanishing file is skipped silently
    }
    try {
      buf = gunzipSync(buf);
    } catch {
      // non-gzip content passes through unchanged
    }
    pushText(buf.toString('utf8'));
  }

  const cur = readIfExists(join(ctx.caddyLogDir, 'access.log'));
  if (cur !== null) {
    pushText(cur);
  }
  return lines;
};

// One JSON.parse per caddy access-log line — the fields the reports extract
// (server/caddy/Caddyfile `format json`). A field is null when absent or
// mistyped. Malformed JSON yields all-null fields.
export interface CaddyEntry {
  duration: number | null;
  method: string | null;
  remoteIp: string | null;
  status: number | null;
  ts: number | null;
  uri: string | null;
}

export const caddyEntry = (line: string): CaddyEntry => {
  let o: unknown;
  try {
    o = JSON.parse(line);
  } catch {
    o = null;
  }
  const obj = (v: unknown): Record<string, unknown> =>
    v !== null && typeof v === 'object' && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : {};
  const e = obj(o);
  const request = obj(e['request']);
  const num = (v: unknown): number | null => (typeof v === 'number' ? v : null);
  const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
  return {
    duration: num(e['duration']),
    method: str(request['method']),
    remoteIp: str(request['remote_ip']),
    status: num(e['status']),
    ts: num(e['ts']),
    uri: str(request['uri']),
  };
};

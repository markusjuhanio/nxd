// core/system/caddy.ts — rebuild Caddy with the ovh + layer4 plugins via xcaddy
// and swap the binary safely (ports update-caddy.sh): --build-only stops
// after the module check; the swap backs up to caddy.prev and restores it
// when the new binary fails to stay active.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { gunzipSync } from 'node:zlib';

import type { ServerContext } from '../runtime/context.ts';

import { cmpStr } from '../pure/format.ts';
import { bin } from '../runtime/bin.ts';
import { caddyEnv } from '../runtime/config.ts';
import { NxdError } from '../runtime/errors.ts';
import { run } from '../runtime/exec.ts';
import { readIfExists } from '../runtime/fsx.ts';

// update-caddy.sh:9,18,35 — echo "...$(cmd)..." masks the substitution's
// failure entirely (non-zero AND spawn error): try/catch → '' plus
// allowFail, the updates.ts:48-63 caddyCur pattern; $( ) strips
// trailing newlines only.
const versionProbe = async (
  ctx: ServerContext,
  path: string,
): Promise<string> => {
  try {
    const r = await run([path, 'version'], {
      allowFail: true,
      runner: ctx.runner,
    });
    return r.stdout.replace(/\n+$/, '');
  } catch {
    return '';
  }
};

// emit carries the five message lines at their bash positions ('out' =
// echo, 'err' = the restore notice); the module-missing failures throw
// NxdError instead so runMain prints them once. A failed child propagates
// ExecError — runMain exits the child's own code and prints its line.
export const updateCaddy = async (
  ctx: ServerContext,
  opts: {
    buildOnly: boolean;
    emit: (line: string, stream: 'out' | 'err') => void;
  },
): Promise<'built' | 'installed' | 'failed'> => {
  const { buildOnly, emit } = opts;
  // update-caddy.sh:7 — mktemp -d + EXIT trap
  const work = mkdtempSync(join(tmpdir(), 'nxd-caddy-'));
  try {
    const built = join(work, 'caddy');
    // update-caddy.sh:9 — old version
    emit(`old version: ${await versionProbe(ctx, bin.caddy)}`, 'out');
    // update-caddy.sh:6,10-13 — GOMAXPROCS=2 xcaddy build; the :6 PATH
    // augmentation is scoped to this child (xcaddy's `go` lookup is the
    // only PATH consumer — every other argv[0] is absolute)
    await run(
      [
        bin.xcaddy,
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
        runner: ctx.runner,
        stdout: 'inherit',
      },
    );
    // update-caddy.sh:15-17 — MODS=$(…) is a bare assignment: its status
    // feeds set -e, so no allowFail; grep -q = substring check
    const mods = (await run([built, 'list-modules'], { runner: ctx.runner }))
      .stdout;
    if (!mods.includes('ovh')) {
      throw new NxdError('failed', 'ovh module missing');
    }
    if (!mods.includes('layer4')) {
      throw new NxdError('failed', 'layer4 module missing');
    }
    // update-caddy.sh:18 — new version
    emit(`new version: ${await versionProbe(ctx, built)}`, 'out');
    // update-caddy.sh:20-23 — ${1:-} checks only the first arg
    if (buildOnly) {
      emit('build ok, not installed', 'out');
      return 'built';
    }
    // update-caddy.sh:25 — set -a; . config.env; . ovh.env; set +a —
    // the shared service env (caddyEnv)
    await run([built, 'validate', '--config', ctx.caddyfile], {
      env: caddyEnv(ctx),
      runner: ctx.runner,
      stdout: 'inherit',
    });
    // update-caddy.sh:26-31 — chown logs, back up, stop, install, start
    await run([bin.chown, '-R', 'caddy:caddy', ctx.caddyLogDir], {
      runner: ctx.runner,
    });
    await run([bin.cp, bin.caddy, `${bin.caddy}.prev`], { runner: ctx.runner });
    await run([bin.systemctl, 'stop', 'caddy'], { runner: ctx.runner });
    await run([bin.install, '-m', '755', built, bin.caddy], {
      runner: ctx.runner,
    });
    await run([bin.systemctl, 'start', 'caddy'], { runner: ctx.runner });
    // update-caddy.sh:32 — sleep 3
    await setTimeout(3000);
    // update-caddy.sh:34-35 — is-active --quiet; a spawn failure is
    // bash's 127 → if-false → the restore path below
    let active = false;
    try {
      const r = await run([bin.systemctl, 'is-active', '--quiet', 'caddy'], {
        allowFail: true,
        runner: ctx.runner,
      });
      active = r.code === 0;
    } catch {
      active = false;
    }
    if (active) {
      emit(
        `ok: Caddy running, version ${await versionProbe(ctx, bin.caddy)}`,
        'out',
      );
      return 'installed';
    }
    // update-caddy.sh:37-40 — restore caddy.prev; a failing restore
    // command throws ExecError → its own exit code via runMain (set -e
    // before the final exit 1)
    emit('Caddy failed to start, restoring previous binary', 'err');
    await run([bin.install, '-m', '755', `${bin.caddy}.prev`, bin.caddy], {
      runner: ctx.runner,
    });
    await run([bin.systemctl, 'start', 'caddy'], { runner: ctx.runner });
    return 'failed';
  } finally {
    rmSync(work, { force: true, recursive: true });
  }
};

// ---------- caddy log window (check-extra.inc:32-33, check-details.sh:11) ----------

// { zcat -f access-*.log.gz 2>/dev/null; cat access.log; } | awk ts>=SINCE
// Rotated files gunzip'd in glob order first, then the live log; only
// lines with "ts":N >= sinceSec survive. The lines stay raw — consumers
// apply their own greps/field extraction.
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
    .sort(cmpStr)) {
    let buf: Buffer;
    try {
      buf = readFileSync(join(ctx.caddyLogDir, name));
    } catch {
      continue; // zcat -f on a vanishing file: stderr dropped, nothing out
    }
    try {
      buf = gunzipSync(buf);
    } catch {
      // zcat -f passes non-gzip content through unchanged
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
// mistyped — the same "no match" as the per-field regexes it replaces (the
// digit regexes never matched a JSON string/bool either). Malformed JSON
// yields all-null fields.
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

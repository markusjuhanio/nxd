#!/usr/bin/env node
// update-caddy.ts — rebuild Caddy with the ovh + layer4 plugins via xcaddy
// and swap the binary safely (ports update-caddy.sh): --build-only stops
// after the module check; the swap backs up to caddy.prev and restores it
// when the new binary fails to stay active.
import { mkdtempSync, rmSync } from 'node:fs';
import { constants, tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';

import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import { bin } from '../../../core/runtime/bin.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { parseEnvFile } from '../../../core/runtime/config.ts';
import { ExecError, run } from '../../../core/runtime/exec.ts';
import { readIfExists } from '../../../core/runtime/fsx.ts';

// update-caddy.sh:9,18,35 — echo "...$(cmd)..." masks the substitution's
// failure entirely (non-zero AND spawn error): try/catch → '' plus
// allowFail, the update-check.ts:60-75 caddyCur pattern; $( ) strips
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

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // update-caddy.sh:7 — mktemp -d + EXIT trap
  const work = mkdtempSync(join(tmpdir(), 'nxd-caddy-'));
  try {
    const built = join(work, 'caddy');
    // update-caddy.sh:9 — old version
    io.out.write(`old version: ${await versionProbe(ctx, bin.caddy)}\n`);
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
      io.err.write('ovh module missing\n');
      return 1;
    }
    if (!mods.includes('layer4')) {
      io.err.write('layer4 module missing\n');
      return 1;
    }
    // update-caddy.sh:18 — new version
    io.out.write(`new version: ${await versionProbe(ctx, built)}\n`);
    // update-caddy.sh:20-23 — ${1:-} checks only the first arg
    if (args[0] === '--build-only') {
      io.out.write('build ok, not installed\n');
      return 0;
    }
    // update-caddy.sh:25 — set -a; . config.env; . ovh.env; set +a; the
    // inner bash -c has no set -e: a missing file only loses its vars
    // (validate still runs). Later file wins on duplicate keys.
    const env: Record<string, string> = {};
    for (const f of [ctx.configEnv, ctx.caddyOvhEnv]) {
      for (const [k, v] of Object.entries(
        parseEnvFile(readIfExists(f) ?? ''),
      )) {
        if (v !== undefined) {
          env[k] = v;
        }
      }
    }
    await run([built, 'validate', '--config', ctx.caddyfile], {
      env,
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
      io.out.write(
        `ok: Caddy running, version ${await versionProbe(ctx, bin.caddy)}\n`,
      );
      return 0;
    }
    // update-caddy.sh:37-40 — restore caddy.prev; a failing restore
    // command throws → its own exit code via the catch (set -e before
    // the final exit 1)
    io.err.write('Caddy failed to start, restoring previous binary\n');
    await run([bin.install, '-m', '755', `${bin.caddy}.prev`, bin.caddy], {
      runner: ctx.runner,
    });
    await run([bin.systemctl, 'start', 'caddy'], { runner: ctx.runner });
    return 1;
  } catch (err) {
    if (err instanceof ExecError) {
      // set -e parity: exit with the failed command's status; the child's
      // own stderr already reached ours via inherit
      return (
        err.code ??
        (err.signal === null ? 1 : 128 + constants.signals[err.signal])
      );
    }
    throw err;
  } finally {
    rmSync(work, { force: true, recursive: true });
  }
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}

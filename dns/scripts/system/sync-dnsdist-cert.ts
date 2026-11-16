#!/usr/bin/env node
// sync-dnsdist-cert.ts — weekly copy of the Caddy wildcard certificate
// into dnsdist's TLS dir plus a dnsdist restart (ports
// sync-dnsdist-cert.sh): dnsdist reads its DoT cert only at startup, so
// the renewed pair must land in /etc/dnsdist/tls root:_dnsdist first.
import { chmodSync, mkdirSync } from 'node:fs';
import { constants } from 'node:os';
import { join } from 'node:path';

import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import { restartDnsdist } from '../../../core/dnsdist/dnsdist.ts';
import { bin } from '../../../core/runtime/bin.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { parseEnvFile } from '../../../core/runtime/config.ts';
import { ExecError, run } from '../../../core/runtime/exec.ts';
import { readIfExists } from '../../../core/runtime/fsx.ts';

export const main = async (
  ctx: ServerContext,
  _args: string[],
  io: Io,
): Promise<number> => {
  try {
    // sync-dnsdist-cert.sh:2 — . config.env; export DOMAIN. The file is
    // root:root 644, so reading it after elevation changes nothing; a
    // missing file leaves DOMAIN empty like bash's failed `.`.
    const domain = parseEnvFile(readIfExists(ctx.configEnv) ?? '').DOMAIN ?? '';
    // sync-dnsdist-cert.sh:6-7 — `wildcard_.` is a literal prefix plus
    // $DOMAIN: an empty DOMAIN leaves the trailing dot, like bash.
    const base = join(
      ctx.caddyAcmeDir,
      `wildcard_.${domain}`,
      `wildcard_.${domain}`,
    );
    const dst = ctx.dnsdistTlsDir;
    // sync-dnsdist-cert.sh:8-9 — mkdir -p, then chown + chmod 750
    mkdirSync(dst, { recursive: true });
    await run([bin.chown, 'root:_dnsdist', dst], { runner: ctx.runner });
    chmodSync(dst, 0o750);
    // sync-dnsdist-cert.sh:10-11 — install -o root -g _dnsdist -m 640,
    // sequential like bash: a .key failure leaves .crt copied, no restart
    for (const ext of ['crt', 'key'] as const) {
      await run(
        [
          bin.install,
          '-o',
          'root',
          '-g',
          '_dnsdist',
          '-m',
          '640',
          `${base}.${ext}`,
          join(dst, `wildcard.${ext}`),
        ],
        { runner: ctx.runner },
      );
    }
    // sync-dnsdist-cert.sh:12 — dnsdist re-reads certs only at startup
    await restartDnsdist(ctx);
  } catch (err) {
    if (err instanceof ExecError) {
      // set -e parity: exit with the failed command's status; the child's
      // own stderr already reached ours via inherit (show-domains.ts:32-38)
      return (
        err.code ??
        (err.signal === null ? 1 : 128 + constants.signals[err.signal])
      );
    }
    throw err;
  }
  // sync-dnsdist-cert.sh:13
  io.out.write('dnsdist certificate synced and dnsdist restarted\n');
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}

// sync-dnsdist-cert.ts — weekly copy of the Caddy wildcard certificate
// into dnsdist's TLS dir plus a dnsdist restart (ports
// sync-dnsdist-cert.sh): dnsdist reads its DoT cert only at startup, so
// the renewed pair must land in /etc/dnsdist/tls root:_dnsdist first.
import { chmodSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { installOwned, restartDnsdist } from '../dnsdist/dnsdist.ts';
import { bin } from '../runtime/bin.ts';
import { parseEnvFile } from '../runtime/config.ts';
import { run } from '../runtime/exec.ts';
import { readIfExists } from '../runtime/fsx.ts';

// A failed child propagates ExecError — runMain exits the child's own
// code and prints its line.
export const syncDnsdistCert = async (ctx: ServerContext): Promise<void> => {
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
  // sync-dnsdist-cert.sh:10-11 — installOwned, sequential like bash: a
  // .key failure leaves .crt copied, no restart
  for (const ext of ['crt', 'key'] as const) {
    await installOwned(ctx, `${base}.${ext}`, join(dst, `wildcard.${ext}`));
  }
  // sync-dnsdist-cert.sh:12 — dnsdist re-reads certs only at startup
  await restartDnsdist(ctx);
};

// core/dnsdist/dnsdist.ts — dnsdist service control and the owned-file
// install shared by the commands: cert sync
// and the `_ip` limit change.
import { chmodSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { bin } from '../runtime/bin.ts';
import { NxdError } from '../runtime/errors.ts';
import { run } from '../runtime/exec.ts';
import { wildcardCrt } from './certs.ts';

// `systemctl restart dnsdist` — under the callers' set -e a non-zero exit
// throws ExecError like any other command.
export const restartDnsdist = async (ctx: ServerContext): Promise<void> => {
  await run([bin.systemctl, 'restart', 'dnsdist'], { runner: ctx.runner });
};

// The `install -m 640 -o root -g _dnsdist SRC DST` run the dnsdist-owned
// files share — no src cleanup (the cert sync installs from
// the ACME dir, which must stay).
export const installOwned = async (
  ctx: ServerContext,
  src: string,
  dst: string,
): Promise<void> => {
  await run(
    [bin.install, '-m', '640', '-o', 'root', '-g', '_dnsdist', src, dst],
    { runner: ctx.runner },
  );
};

// Weekly copy of the Caddy wildcard certificate into dnsdist's TLS dir
// plus a dnsdist restart (ports sync-dnsdist-cert): dnsdist reads its
// DoT cert only at startup, so the renewed pair must land in
// /etc/dnsdist/tls root:_dnsdist first. A failed child propagates
// ExecError — runMain exits the child's own code and prints its line.
export const syncDnsdistCert = async (ctx: ServerContext): Promise<void> => {
  // the shared wildcardCrt path minus the
  // .crt ext gives the .crt/.key basename pair (`wildcard_.` literal +
  // $DOMAIN; an empty DOMAIN leaves the trailing dot, like bash)
  const base = wildcardCrt(ctx).slice(0, -'.crt'.length);
  const dst = ctx.dnsdistTlsDir;
  // verify the source pair before anything lands in /etc/dnsdist/tls:
  // both files must parse and the cert's public key must be the key's
  // (scan 4e — a bad pair plus the restart takes all of DNS down,
  // not just DoT). allowFail keeps a corrupt file from surfacing as
  // ExecError; the verify failure is NxdError like the other checks.
  const quiet = {
    allowFail: true,
    runner: ctx.runner,
    stderr: 'ignore',
  } as const;
  const crtOk = await run(
    [bin.openssl, 'x509', '-in', `${base}.crt`, '-noout'],
    quiet,
  );
  const keyOk = await run(
    [bin.openssl, 'pkey', '-in', `${base}.key`, '-noout'],
    quiet,
  );
  const crtPub = await run(
    [bin.openssl, 'x509', '-in', `${base}.crt`, '-pubkey', '-noout'],
    quiet,
  );
  const keyPub = await run(
    [bin.openssl, 'pkey', '-in', `${base}.key`, '-pubout'],
    quiet,
  );
  if (
    crtOk.code !== 0 ||
    keyOk.code !== 0 ||
    crtPub.code !== 0 ||
    keyPub.code !== 0 ||
    crtPub.stdout !== keyPub.stdout
  ) {
    throw new NxdError(
      'failed',
      'cert/key pair does not verify, dnsdist not restarted',
    );
  }
  // mkdir -p, then chown + chmod 750
  mkdirSync(dst, { recursive: true });
  await run([bin.chown, 'root:_dnsdist', dst], { runner: ctx.runner });
  chmodSync(dst, 0o750);
  // installOwned, sequential like bash: a
  // .key failure leaves .crt copied, no restart
  for (const ext of ['crt', 'key'] as const) {
    await installOwned(ctx, `${base}.${ext}`, join(dst, `wildcard.${ext}`));
  }
  // dnsdist re-reads certs only at startup
  await restartDnsdist(ctx);
};

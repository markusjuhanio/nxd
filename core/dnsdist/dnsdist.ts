// core/dnsdist/dnsdist.ts — dnsdist service control and the owned-file
// install shared by the certificate sync and `_ip` limit commands.
import { chmodSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { programPaths } from '../runtime/bin.ts';
import { NxdError } from '../runtime/errors.ts';
import { run } from '../runtime/exec.ts';
import { buildWildcardCertificatePath } from './certs.ts';

// `systemctl restart dnsdist` — a non-zero exit throws ExecError.
export const restartDnsdist = async (context: ServerContext): Promise<void> => {
  await run([programPaths.systemctl, 'restart', 'dnsdist'], {
    runner: context.dependencies.runner,
  });
};

// The `install -m 640 -o root -g _dnsdist SRC DST` command shared by
// dnsdist-owned files. There is no source cleanup because the certificate
// sync installs from the ACME directory, which must stay.
export const installDnsdistOwnedFile = async (
  context: ServerContext,
  sourcePath: string,
  destinationPath: string,
): Promise<void> => {
  await run(
    [
      programPaths.install,
      '-m',
      '640',
      '-o',
      'root',
      '-g',
      '_dnsdist',
      sourcePath,
      destinationPath,
    ],
    { runner: context.dependencies.runner },
  );
};

// Weekly copy of the Caddy wildcard certificate into dnsdist's TLS directory
// plus a dnsdist restart. dnsdist reads its DoT certificate only at startup,
// so the renewed pair must land in /etc/dnsdist/tls as root:_dnsdist first.
// A failed child propagates ExecError — runMain exits the child's own code
// and prints its line.
export const syncDnsdistCertificate = async (
  context: ServerContext,
): Promise<void> => {
  // The shared certificate path minus the .crt extension gives the
  // .crt/.key basename pair.
  const certificateBasePath = buildWildcardCertificatePath(context).slice(
    0,
    -'.crt'.length,
  );
  const destinationPath = context.dnsdistTlsDir;

  // Verify the source pair before anything lands in /etc/dnsdist/tls:
  // both files must parse and the certificate's public key must match the
  // key's public key. A bad pair plus the restart would take all DNS down,
  // not just DoT. allowFail keeps a corrupt file from surfacing as ExecError;
  // the verify failure is NxdError like the other checks.
  const quietRunOptions = {
    allowFail: true,
    runner: context.dependencies.runner,
    stderr: 'ignore',
  } as const;
  const certificateParseResult = await run(
    [
      programPaths.openssl,
      'x509',
      '-in',
      `${certificateBasePath}.crt`,
      '-noout',
    ],
    quietRunOptions,
  );
  const keyParseResult = await run(
    [
      programPaths.openssl,
      'pkey',
      '-in',
      `${certificateBasePath}.key`,
      '-noout',
    ],
    quietRunOptions,
  );
  const certificatePublicKeyResult = await run(
    [
      programPaths.openssl,
      'x509',
      '-in',
      `${certificateBasePath}.crt`,
      '-pubkey',
      '-noout',
    ],
    quietRunOptions,
  );
  const keyPublicKeyResult = await run(
    [
      programPaths.openssl,
      'pkey',
      '-in',
      `${certificateBasePath}.key`,
      '-pubout',
    ],
    quietRunOptions,
  );

  if (
    certificateParseResult.code !== 0 ||
    keyParseResult.code !== 0 ||
    certificatePublicKeyResult.code !== 0 ||
    keyPublicKeyResult.code !== 0 ||
    certificatePublicKeyResult.stdout !== keyPublicKeyResult.stdout
  ) {
    throw new NxdError(
      'failed',
      'cert/key pair does not verify, dnsdist not restarted',
    );
  }

  // mkdir -p, then chown + chmod 750.
  mkdirSync(destinationPath, { recursive: true });
  await run([programPaths.chown, 'root:_dnsdist', destinationPath], {
    runner: context.dependencies.runner,
  });
  chmodSync(destinationPath, 0o750);

  // Install sequentially: a .key failure leaves .crt copied and skips the restart.
  for (const extension of ['crt', 'key'] as const) {
    await installDnsdistOwnedFile(
      context,
      `${certificateBasePath}.${extension}`,
      join(destinationPath, `wildcard.${extension}`),
    );
  }

  // dnsdist reads certificates again only at startup.
  await restartDnsdist(context);
};

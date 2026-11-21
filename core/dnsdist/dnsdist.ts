// core/dnsdist/dnsdist.ts — dnsdist service control and the owned-file
// install shared by the commands: sync-dnsdist-cert.sh:12 (cert sync)
// and rate-limit.sh:57 (`_ip` limit change).
import type { ServerContext } from '../runtime/context.ts';

import { bin } from '../runtime/bin.ts';
import { run } from '../runtime/exec.ts';

// `systemctl restart dnsdist` — under the callers' set -e a non-zero exit
// throws ExecError like any other command.
export const restartDnsdist = async (ctx: ServerContext): Promise<void> => {
  await run([bin.systemctl, 'restart', 'dnsdist'], { runner: ctx.runner });
};

// The `install -m 640 -o root -g _dnsdist SRC DST` run the dnsdist-owned
// files share — no src cleanup (sync-dnsdist-cert.sh:10-11 installs from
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

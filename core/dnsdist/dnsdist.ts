// core/dnsdist/dnsdist.ts — dnsdist service control and owned-file
// installs shared by the commands: sync-dnsdist-cert.sh:12 (cert sync)
// and rate-limit.sh:57 (`_ip` limit change). The `--check-config` gate
// the lifecycle commands used is gone since roadmap 2 b2-3 — the
// generated users.lua is validated by renderChecked before publish.
import type { ServerContext } from '../runtime/context.ts';

import { bin } from '../runtime/bin.ts';
import { run } from '../runtime/exec.ts';
import { rmForce } from '../runtime/fsx.ts';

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

// The create-case write the dnsdist-owned data files share (debug.lua,
// limits.lua; rate-limit.sh:42-48, debug-user.sh:35-37): the caller fills
// a tmp file in dst's dir, installAs runs installOwned and always removes
// the tmp — the finally extends the cleanup to a failed install like a
// normal rm -f would not need to.
export const installAs = async (
  ctx: ServerContext,
  src: string,
  dst: string,
): Promise<void> => {
  try {
    await installOwned(ctx, src, dst);
  } finally {
    rmForce(src);
  }
};

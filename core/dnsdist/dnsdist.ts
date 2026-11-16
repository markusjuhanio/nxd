// core/dnsdist/dnsdist.ts — dnsdist service control shared by the commands that
// restart it: sync-dnsdist-cert.sh:12 (cert sync) and rate-limit.sh:57
// (`_ip` limit change — lands with rate-limit at S5). The `--check-config`
// half (rate-limit.sh:52, run as the _dnsdist user) joins at S5 too.
import type { ServerContext } from '../runtime/context.ts';

import { bin } from '../runtime/bin.ts';
import { run } from '../runtime/exec.ts';

// `systemctl restart dnsdist` — under the callers' set -e a non-zero exit
// throws ExecError like any other command.
export const restartDnsdist = async (ctx: ServerContext): Promise<void> => {
  await run([bin.systemctl, 'restart', 'dnsdist'], { runner: ctx.runner });
};

const dnsdistCheck = async (
  ctx: ServerContext,
  argv: string[],
): Promise<boolean> => {
  try {
    const r = await run(argv, {
      allowFail: true,
      runner: ctx.runner,
      stderr: 'ignore',
      stdout: 'ignore',
    });
    return r.code === 0;
  } catch {
    return false;
  }
};

// rate-limit.sh:52 — `sudo -u _dnsdist dnsdist --check-config -C
// /etc/dnsdist/dnsdist.conf >/dev/null 2>&1`: output discarded; any
// failure (non-zero, signal, spawn error) is bash's `if !` false branch.
export const checkDnsdistConfig = (ctx: ServerContext): Promise<boolean> => {
  return dnsdistCheck(ctx, [
    bin.sudo,
    '-u',
    '_dnsdist',
    bin.dnsdist,
    '--check-config',
    '-C',
    ctx.dnsdistConf,
  ]);
};

// add-profile.sh:63, del-profile.sh:23, rotate-doh-path.sh:18,
// rotate-dot-name.sh:19 — the lifecycle commands run the same check
// BARE as root (they are already root), not via `sudo -u _dnsdist`.
export const checkDnsdistConfigRoot = (
  ctx: ServerContext,
): Promise<boolean> => {
  return dnsdistCheck(ctx, [
    bin.dnsdist,
    '--check-config',
    '-C',
    ctx.dnsdistConf,
  ]);
};

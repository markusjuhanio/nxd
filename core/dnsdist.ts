// core/dnsdist.ts — dnsdist service control shared by the commands that
// restart it: sync-dnsdist-cert.sh:12 (cert sync) and rate-limit.sh:57
// (`_ip` limit change — lands with rate-limit at S5). The `--check-config`
// half (rate-limit.sh:52, run as the _dnsdist user) joins at S5 too.
import type { ServerContext } from './context.ts';

import { bin } from './bin.ts';
import { run } from './exec.ts';

// `systemctl restart dnsdist` — under the callers' set -e a non-zero exit
// throws ExecError like any other command.
export const restartDnsdist = async (ctx: ServerContext): Promise<void> => {
  await run([bin.systemctl, 'restart', 'dnsdist'], { runner: ctx.runner });
};

// rate-limit.sh:52 — `sudo -u _dnsdist dnsdist --check-config -C
// /etc/dnsdist/dnsdist.conf >/dev/null 2>&1`: output discarded; any
// failure (non-zero, signal, spawn error) is bash's `if !` false branch.
export const checkDnsdistConfig = async (
  ctx: ServerContext,
): Promise<boolean> => {
  try {
    const r = await run(
      [
        bin.sudo,
        '-u',
        '_dnsdist',
        bin.dnsdist,
        '--check-config',
        '-C',
        ctx.dnsdistConf,
      ],
      {
        allowFail: true,
        runner: ctx.runner,
        stderr: 'ignore',
        stdout: 'ignore',
      },
    );
    return r.code === 0;
  } catch {
    return false;
  }
};

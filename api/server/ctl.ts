import type { ApiCtlResult } from '../../commands/api/api-ctl.ts';

import { programPaths } from '../../core/runtime/bin.ts';
import { NxdError, type NxdErrorKind } from '../../core/runtime/errors.ts';
import { run, type Runner } from '../../core/runtime/exec.ts';

export const NODE_PATH = '/usr/bin/node';
const API_CTL_PATH = '/opt/nxd/commands/api/api-ctl.ts';

// wrapper for api-ctl
// api-ctl is a cli tool that runs as root
// this is needed because the api server runs as non-root user
// and some actions need root privileges
export const ctl = async <T extends keyof ApiCtlResult>(
  action: T,
  args: string[],
  runner?: Runner,
): Promise<ApiCtlResult[T]> => {
  const r = await run(
    [programPaths.sudo, '-n', NODE_PATH, API_CTL_PATH, action, ...args],
    { allowFail: true, runner, stderr: 'capture' },
  );

  if (r.code === 0) {
    return JSON.parse(r.stdout) as ApiCtlResult[T];
  }

  // parse propagated error from api-ctl
  let propagated: NxdError | null = null;
  try {
    const parsed = JSON.parse(r.stdout) as {
      error?: { kind: NxdErrorKind; message: string };
    };
    if (parsed.error !== undefined) {
      propagated = new NxdError(parsed.error.kind, parsed.error.message);
    }
  } catch {
    // not JSON. fall through to the generic error
  }

  throw propagated ?? new NxdError('failed', 'unexpected error');
};

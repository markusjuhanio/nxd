import type { ApiCtlResult } from '../../commands/api/api-ctl.ts';

import { bin } from '../../core/runtime/bin.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { run, type Runner } from '../../core/runtime/exec.ts';

// wrapper for api-ctl
// api-ctl is a cli tool that runs as root
// this is needed because the api server runs as non-root user
export const ctl = async <T extends keyof ApiCtlResult>(
  action: T,
  args: string[],
  runner?: Runner,
): Promise<ApiCtlResult[T]> => {
  const r = await run(
    [
      bin.sudo,
      '-n',
      '/usr/bin/node',
      '/opt/nxd/commands/api/api-ctl.ts',
      action,
      ...args,
    ],
    { allowFail: true, runner, stderr: 'inherit' },
  );

  if (r.code !== 0) {
    //throw new NxdError('failed', 'unexpected error');
    throw new Error(r.stderr);
  }

  return JSON.parse(r.stdout) as ApiCtlResult[T];
};

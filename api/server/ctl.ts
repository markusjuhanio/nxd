import type { AccountDetails } from '../../core/accounts/accounts.ts';
import type { CheckData } from '../../core/checks/check.ts';

import { bin } from '../../core/runtime/bin.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { run, type Runner } from '../../core/runtime/exec.ts';

type ApiCtlResults = {
  check: CheckData;
  getAccountById: AccountDetails;
};

// wrapper for api-ctl
// api-ctl is a cli tool that runs as root
// this is needed because the api server runs as non-root user
export const ctl = async <T extends keyof ApiCtlResults>(
  action: T,
  args: string[],
  runner?: Runner,
): Promise<ApiCtlResults[T]> => {
  const r = await run(
    [
      bin.sudo,
      '-n',
      '/usr/bin/node',
      '/opt/nxd/commands/api/api-ctl.ts',
      action,
      ...args,
    ],
    { allowFail: true, runner, stderr: 'capture' },
  );

  if (r.code !== 0) {
    // TODO: return custom err msg
    throw new NxdError('failed', r.stderr);
  }

  return JSON.parse(r.stdout) as ApiCtlResults[T];
};

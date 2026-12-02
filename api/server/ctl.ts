import type { AccountDetails } from '../../core/accounts/accounts.ts';
import type { CheckData } from '../../core/checks/check.ts';

import { bin } from '../../core/runtime/bin.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { run, type Runner } from '../../core/runtime/exec.ts';

type ApiCtlResults = {
  check: CheckData;
  getAccountById: AccountDetails;
};

type ApiCtlParams = {
  check: [];
  getAccountById: [accountId: string];
};

// wrapper for api-ctl
// api-ctl is a cli tool that runs as root
// this is needed because the api server runs as non-root user
export const ctl = async <T extends keyof ApiCtlResults>(
  action: T,
  params?: ApiCtlParams[T],
  runner?: Runner,
): Promise<ApiCtlResults[T]> => {
  const r = await run(
    [
      bin.sudo,
      '-n',
      '/usr/bin/node',
      '/opt/nxd/commands/api/api-ctl.ts',
      action,
      ...(params || []),
    ],
    { allowFail: true, runner, stderr: 'capture' },
  );

  if (r.code !== 0) {
    throw new NxdError('failed', 'api-ctl failed');
  }

  return JSON.parse(r.stdout) as ApiCtlResults[T];
};

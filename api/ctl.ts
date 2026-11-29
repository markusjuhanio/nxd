import { bin } from '../core/runtime/bin.ts';
import { NxdError } from '../core/runtime/errors.ts';
import { run, type Runner } from '../core/runtime/exec.ts';

// wrapper for api-ctl
// api-ctl is a cli tool that runs as root
// this is needed because the api server runs as non-root user
export const apiCtl = async (
  action: string,
  runner?: Runner,
): Promise<unknown> => {
  const r = await run(
    [
      bin.sudo,
      '-n',
      '/usr/bin/node',
      '/opt/nxd/commands/api/api-ctl.ts',
      action,
    ],
    { allowFail: true, runner, stderr: 'capture' },
  );
  if (r.code !== 0) {
    throw new NxdError('failed', 'api-ctl failed');
  }
  return JSON.parse(r.stdout);
};

// core/runtime/elevate.ts — re-exec this entry point under sudo when not root,
// replacing the bash `exec sudo "$0" "$@"` first line of every script.
// sudo gets the resolved .ts path + node binary explicitly so PATH and the
// symlinked /usr/local/bin name do not matter.
import { realpathSync } from 'node:fs';

import { bin } from './bin.ts';
import { execCode, run } from './exec.ts';

// Never returns: exits with the elevated child's status.
export const elevate = async (): Promise<never> => {
  const script = realpathSync(process.argv[1] ?? '');
  const r = await run(
    [bin.sudo, process.execPath, script, ...process.argv.slice(2)],
    { allowFail: true, stderr: 'inherit', stdin: 'inherit', stdout: 'inherit' },
  );
  process.exit(execCode(r));
};

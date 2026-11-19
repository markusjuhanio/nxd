// public-page.ts — publish or remove the built public info page at the
// domain root (ports public-page.sh; no set -e — the mkdir/install/chmod
// and rm failures the bash flow tolerated now throw, hidden error #3).
// Typed: the result out, NxdError/ExecError on failure.
import { chmodSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { bin } from '../runtime/bin.ts';
import { parseEnvFile } from '../runtime/config.ts';
import { NxdError } from '../runtime/errors.ts';
import { run } from '../runtime/exec.ts';
import { isFile, readIfExists, rmForce } from '../runtime/fsx.ts';

export interface PublicPageResult {
  domain: string;
}

export const setPublicPage = async (
  ctx: ServerContext,
  on: boolean,
): Promise<PublicPageResult> => {
  // public-page.sh:6 — . config.env; only DOMAIN is used
  const domain = parseEnvFile(readIfExists(ctx.configEnv) ?? '').DOMAIN ?? '';
  const dir = dirname(ctx.publicIndex);
  if (on) {
    // public-page.sh:11 — the built page must exist first
    const built = join(ctx.publicBuiltDir, 'index.html');
    if (!isFile(built)) {
      throw new NxdError('failed', 'build the page first: build-public-page');
    }
    // public-page.sh:12-14 — mkdir -p, install -m 644, chmod 755
    mkdirSync(dir, { recursive: true });
    await run([bin.install, '-m', '644', built, join(dir, 'index.html')], {
      runner: ctx.runner,
    });
    chmodSync(dir, 0o755);
    return { domain };
  }
  // public-page.sh:17-18 — rm -f the live page; a real rm failure now
  // exits non-zero like every other step (bash printed the diagnostic
  // but still ran the echo and exited 0)
  const target = join(dir, 'index.html');
  const reason = rmForce(target);
  if (reason !== null) {
    throw new NxdError('failed', `rm: cannot remove '${target}': ${reason}`);
  }
  return { domain };
};

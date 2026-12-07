// core/dnsdist/safesearch.ts — the kids SafeSearch spoof list: the
// canonical engine addresses dnsdist answers with, resolved hourly via
// the local unbound into the store's safesearch table (the table feeds
// config.cdb's `safe/<target>` keys).
import type { ServerContext } from '../runtime/context.ts';

import { compareStrings } from '../pure/format.ts';
import { programPaths } from '../runtime/bin.ts';
import { run } from '../runtime/exec.ts';

// the spoof targets, kept in file order (not sorted).
export const SAFE_TARGETS = [
  'forcesafesearch.google.com',
  'strict.bing.com',
  'safe.duckduckgo.com',
  'restrict.youtube.com',
] as const;

// dotted-quad IPv4 or a lowercase-hex/colon IPv6-ish token.
const SAFE_IP_RE = /^([0-9]{1,3}\.){3}[0-9]{1,3}$|^[0-9a-f]*:[0-9a-f:]+$/;

// A and AAAA dig +short lookups against the local unbound, answer lines
// filtered to addresses, sorted unique. allowFail keeps partial stdout
// on a non-zero dig exit; a rejected run (spawn error) yields no lines
// for that type.
export const resolveSafeSearchIps = async (
  ctx: ServerContext,
  target: string,
): Promise<string[]> => {
  const lines: string[] = [];
  for (const type of ['A', 'AAAA'] as const) {
    try {
      const r = await run(
        [
          programPaths.dig,
          '+short',
          '+time=3',
          '+tries=2',
          '-p',
          '5335',
          '@127.0.0.1',
          target,
          type,
        ],
        { allowFail: true, runner: ctx.dependencies.runner },
      );
      lines.push(...r.stdout.split('\n'));
    } catch {
      // spawn failure → empty output for this type
    }
  }

  return [...new Set(lines.filter((l) => SAFE_IP_RE.test(l)))].sort(
    compareStrings,
  );
};

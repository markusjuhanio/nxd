// core/dnsdist/safesearch.ts — the kids SafeSearch spoof list: the canonical
// engine addresses dnsdist answers with. the hourly job resolves them through
// the local unbound into the store's safesearch table, which feeds
// config.cdb's `safe/<target>` keys.
import type { ServerContext } from '../runtime/context.ts';

import { compareStrings } from '../pure/format.ts';
import { programPaths } from '../runtime/bin.ts';
import { run } from '../runtime/exec.ts';

// the spoof targets, kept in file order rather than sorted.
export const SAFE_SEARCH_TARGETS = [
  'forcesafesearch.google.com',
  'strict.bing.com',
  'safe.duckduckgo.com',
  'restrict.youtube.com',
] as const;

// match a dotted-quad IPv4 address or a loose IPv6-shaped token. the IPv6
// check is intentionally broad because dig +short can return compressed and
// expanded forms.
const SAFE_SEARCH_ADDRESS_PATTERN =
  /^([0-9]{1,3}\.){3}[0-9]{1,3}$|^[0-9a-f]*:[0-9a-f:]+$/;

// run A and AAAA dig +short lookups against the local unbound, keep address
// lines, then return them sorted and unique. allowFail keeps partial stdout
// on a non-zero dig exit; a rejected run yields no lines for that type.
export const resolveSafeSearchAddresses = async (
  context: ServerContext,
  target: string,
): Promise<string[]> => {
  const lines: string[] = [];
  for (const queryType of ['A', 'AAAA'] as const) {
    try {
      const result = await run(
        [
          programPaths.dig,
          '+short',
          '+time=3',
          '+tries=2',
          '-p',
          '5335',
          '@127.0.0.1',
          target,
          queryType,
        ],
        { allowFail: true, runner: context.dependencies.runner },
      );
      lines.push(...result.stdout.split('\n'));
    } catch {
      // a spawn failure means empty output for this query type.
    }
  }

  const addresses = new Set<string>();
  for (const line of lines) {
    if (SAFE_SEARCH_ADDRESS_PATTERN.test(line)) {
      addresses.add(line);
    }
  }
  return [...addresses].sort(compareStrings);
};

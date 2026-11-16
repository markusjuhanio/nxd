// core/dnsdist/safesearch.ts — the kids SafeSearch spoof list
// (data/safesearch.lua): the canonical engine addresses dnsdist answers
// with (dnsdist.conf:16,24-31,183-195,221-223), resolved hourly via the
// local unbound and rendered in the exact format the Lua loader and the
// bash why.sh:50 reader expect. Ports
// dns/scripts/system/safesearch-update.sh (bash deleted at S12).
import type { ServerContext } from '../runtime/context.ts';

import { cmpStr } from '../pure/format.ts';
import { bin } from '../runtime/bin.ts';
import { run } from '../runtime/exec.ts';

// safesearch-update.sh:7 — TARGETS, kept in file order (not sorted).
export const SAFE_TARGETS = [
  'forcesafesearch.google.com',
  'strict.bing.com',
  'safe.duckduckgo.com',
  'restrict.youtube.com',
] as const;

// safesearch-update.sh:8 IPRE — the grep -E pattern, JS-compatible ERE:
// dotted-quad IPv4 or a lowercase-hex/colon IPv6-ish token.
const SAFE_IP_RE = /^([0-9]{1,3}\.){3}[0-9]{1,3}$|^[0-9a-f]*:[0-9a-f:]+$/;

// safesearch-update.sh:12-14 — `for TYPE in A AAAA` dig +short lookups
// piped through grep -E | sort -u. allowFail keeps partial stdout on a
// non-zero dig exit (the bash pipeline's `|| true` masked every dig
// failure into "whatever stdout came back"); a rejected run (spawn
// error) yields no lines for that type, like bash's masked
// "command not found".
export const resolveSafeSearchIps = async (
  ctx: ServerContext,
  target: string,
): Promise<string[]> => {
  const lines: string[] = [];
  for (const type of ['A', 'AAAA'] as const) {
    try {
      const r = await run(
        [
          bin.dig,
          '+short',
          '+time=3',
          '+tries=2',
          '-p',
          '5335',
          '@127.0.0.1',
          target,
          type,
        ],
        { allowFail: true, runner: ctx.runner },
      );
      lines.push(...r.stdout.split('\n'));
    } catch {
      // spawn failure → empty output for this type (bash parity)
    }
  }
  return [...new Set(lines.filter((l) => SAFE_IP_RE.test(l)))].sort(cmpStr);
};

// safesearch-update.sh:10,20,22 — `return {` + one `  ["t"] = "ips",` row
// per entry + `}`, every line \n-terminated like the echo lines.
export const renderSafeSearchLua = (
  entries: readonly (readonly [string, readonly string[]])[],
): string => {
  const rows = entries.map(
    ([target, ips]) => `  ["${target}"] = "${ips.join(',')}",`,
  );
  return `return {\n${rows.join('\n')}\n}\n`;
};

// core/runtime/config.ts — parse KEY=VALUE env files. Consumers: server/config.env
// (DOMAIN=...), /etc/ovh-dynhost.env and /etc/caddy/ovh.env; the subset
// below covers what those files use.
import type { ServerContext } from './context.ts';

import { readIfExists } from './fsx.ts';

// sed -n 's/^KEY=//p' — every matching line's remainder, newline-joined
// like $( ) output (no trailing newline). Shared by the KEY= status-file
// readers (checks/probes.ts, checks/status.ts, system/update-check.ts).
export const sedValues = (text: string, key: string): string => {
  const re = new RegExp(`^${key}=(.*)$`, 'gm');
  return [...text.matchAll(re)]
    .map((m) => m[1])
    .join('\n')
    .replace(/\n+$/, '');
};

export const parseEnvFile = (
  text: string,
): Record<string, string | undefined> => {
  const out: Record<string, string | undefined> = {};
  for (const line of text.split('\n')) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(
      line,
    );
    if (!m) {
      continue;
    }
    let value = m[2].trim();
    const quote = value[0];
    if (
      (quote === '"' || quote === "'") &&
      value.length > 1 &&
      value.endsWith(quote)
    ) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, '');
    }
    out[m[1]] = value;
  }
  return out;
};

// The env Caddy runs with — its two systemd EnvironmentFiles merged
// later-wins (update-caddy.sh:25 set -a / . env / . ovh.env); a missing
// file only loses its vars. Shared by deploy's `caddy adapt` gate and
// update-caddy's `caddy validate` so both check what the service loads.
export const caddyEnv = (ctx: ServerContext): Record<string, string> => {
  const env: Record<string, string> = {};
  for (const f of [ctx.configEnv, ctx.caddyOvhEnv]) {
    for (const [k, v] of Object.entries(parseEnvFile(readIfExists(f) ?? ''))) {
      if (v !== undefined) {
        env[k] = v;
      }
    }
  }
  return env;
};

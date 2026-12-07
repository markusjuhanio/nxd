// Parse KEY=VALUE environment files. Consumers: server/config.env (DOMAIN=...),
// /etc/ovh-dynhost.env and /etc/caddy/ovh.env; the subset below covers
// what those files use.
import type { ServerContext } from './context.ts';

import { readIfExists } from './fsx.ts';

// Every KEY= line's remainder, newline-joined with no trailing newline.
// Shared by the KEY= status-file readers (checks/probes.ts,
// checks/status.ts, system/updates.ts).
export const extractValuesForKey = (text: string, key: string): string => {
  const keyPattern = new RegExp(`^${key}=(.*)$`, 'gm');
  return [...text.matchAll(keyPattern)]
    .map((match) => match[1])
    .join('\n')
    .replace(/\n+$/, '');
};

// "KEY=value" / "export KEY=value" lines; non-matching lines are
// skipped. The value is trimmed, extra `=` stay in it, a matched
// quote pair strips, else a trailing ` #` comment is cut.
export const parseEnvironmentFile = (
  text: string,
): Record<string, string | undefined> => {
  const values: Record<string, string | undefined> = {};
  for (const line of text.split('\n')) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(
      line,
    );
    if (!match) {
      continue;
    }

    let value = match[2].trim();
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

    values[match[1]] = value;
  }
  return values;
};

// The environment Caddy runs with — its two systemd EnvironmentFiles merged
// later-wins; a missing file only loses its vars. Shared by deploy's
// `caddy adapt` gate and update-caddy's `caddy validate` so both check
// what the service loads.
export const caddyEnvironment = (
  context: ServerContext,
): Record<string, string> => {
  const environment: Record<string, string> = {};
  for (const environmentFile of [context.configEnv, context.caddyOvhEnv]) {
    for (const [key, value] of Object.entries(
      parseEnvironmentFile(readIfExists(environmentFile) ?? ''),
    )) {
      if (value !== undefined) {
        environment[key] = value;
      }
    }
  }
  return environment;
};

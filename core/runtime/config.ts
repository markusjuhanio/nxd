import type { ServerContext } from './context.ts';

import { readIfExists } from './fsx.ts';

// returns every KEY= remainder joined by newlines, with trailing newlines
// removed.
export const extractValuesForKey = (text: string, key: string): string => {
  const keyPattern = new RegExp(`^${key}=(.*)$`, 'gm');
  return [...text.matchAll(keyPattern)]
    .map((match) => match[1])
    .join('\n')
    .replace(/\n+$/, '');
};

// parses KEY=value and export KEY=value lines; skips all other lines.
// values are trimmed; a matching quote pair strips, otherwise a trailing
// ` #` comment is cut.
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

// merges configEnv then caddyOvhEnv; later values win and missing files
// contribute nothing.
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

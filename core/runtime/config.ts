// core/runtime/config.ts — parse KEY=VALUE env files. Consumers: server/config.env
// (DOMAIN=...), /etc/ovh-dynhost.env and /etc/caddy/ovh.env; the subset
// below covers what those files use.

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

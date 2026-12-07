// core/dnsdist/certs.ts — the wildcard-cert helpers (check-all,
// check-details, sync-dnsdist-cert): enddate read and days left, and
// the Caddy ACME path the cert sync copies from.
import { X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { parseEnvironmentFile } from '../runtime/config.ts';
import { readIfExists } from '../runtime/fsx.ts';

// the cert's expiry date as text — '' on failure. X509Certificate.validTo
// prints the same "Nov  5 12:34:56 2026 GMT" text openssl does; a missing
// or unparsable file is ''.
export const certEnddate = (crt: string): string => {
  try {
    return new X509Certificate(readFileSync(crt)).validTo;
  } catch {
    return '';
  }
};

// openssl's date text as epoch seconds; a parse failure reads as 0.
export const enddateSec = (end: string): number => {
  const ms = Date.parse(end);
  return Number.isNaN(ms) ? 0 : Math.floor(ms / 1000);
};

// the Caddy wildcard cert path: a literal `wildcard_.` prefix plus the
// domain. An empty DOMAIN leaves the trailing dot.
export const wildcardCrt = (ctx: ServerContext): string => {
  const domain =
    parseEnvironmentFile(readIfExists(ctx.configEnv) ?? '').DOMAIN ?? '';
  return join(
    ctx.caddyAcmeDir,
    `wildcard_.${domain}`,
    `wildcard_.${domain}.crt`,
  );
};

// days left on a cert. A '' enddate (missing or unparsable file) is
// null; otherwise the truncated day count.
export const certDays = (crt: string, nowSec: number): number | null => {
  const e = certEnddate(crt);
  return e === '' ? null : Math.trunc((enddateSec(e) - nowSec) / 86400);
};

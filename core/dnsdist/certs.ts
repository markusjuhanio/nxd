// core/dnsdist/certs.ts — the wildcard-cert helpers (check-all.sh:13-19,
// check-details.sh:108, sync-dnsdist-cert.sh:6-7): enddate read and days
// left, and the Caddy ACME path the cert sync copies from.
import { X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { parseEnvFile } from '../runtime/config.ts';
import { readIfExists } from '../runtime/fsx.ts';

// openssl x509 -in <crt> -noout -enddate | cut -d= -f2 — '' on failure.
// X509Certificate.validTo prints the same "Nov  5 12:34:56 2026 GMT" text
// openssl does (verified against its format); a missing or unparsable file
// is '' like openssl's error path — its stderr leak on the two
// non-quiet call sites is gone with the spawn (plan Limits).
export const certEnddate = (crt: string): string => {
  try {
    return new X509Certificate(readFileSync(crt)).validTo;
  } catch {
    return '';
  }
};

// date -d "<enddate>" +%s — openssl's date text through GNU date; a parse
// failure behaves like the empty $( ) in the bash arithmetic → 0.
export const enddateSec = (end: string): number => {
  const ms = Date.parse(end);
  return Number.isNaN(ms) ? 0 : Math.floor(ms / 1000);
};

// check-all.sh:13-15 / sync-dnsdist-cert.sh:6-7 — the Caddy wildcard
// cert path, `wildcard_.` literal prefix + $DOMAIN; an empty DOMAIN
// leaves the trailing dot like bash's unset variable.
export const wildcardCrt = (ctx: ServerContext): string => {
  const domain = parseEnvFile(readIfExists(ctx.configEnv) ?? '').DOMAIN ?? '';
  return join(
    ctx.caddyAcmeDir,
    `wildcard_.${domain}`,
    `wildcard_.${domain}.crt`,
  );
};

// check-all.sh:16 / check-details.sh:108 — days left on a cert: '' on
// the enddate probe (missing/unparsable) is null; otherwise truncated
// days like the bash $(( (E - NOW) / 86400 )).
export const certDays = (crt: string, nowSec: number): number | null => {
  const e = certEnddate(crt);
  return e === '' ? null : Math.trunc((enddateSec(e) - nowSec) / 86400);
};

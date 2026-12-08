// core/dnsdist/certs.ts — the wildcard-certificate helpers used by
// check-all, check-details and sync-dnsdist-cert: read the end date,
// count the days left, and build the Caddy ACME path.
import { X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { parseEnvironmentFile } from '../runtime/config.ts';
import { readIfExists } from '../runtime/fsx.ts';

// The certificate end date as text — '' on failure. X509Certificate.validTo
// prints the same "Nov  5 12:34:56 2026 GMT" text openssl does; a missing
// or unparsable file is ''.
export const readCertificateEndDate = (certificatePath: string): string => {
  try {
    return new X509Certificate(readFileSync(certificatePath)).validTo;
  } catch {
    return '';
  }
};

// OpenSSL's date text as epoch seconds; a parse failure reads as 0.
export const parseCertificateEndDateSeconds = (endDateText: string): number => {
  const milliseconds = Date.parse(endDateText);
  return Number.isNaN(milliseconds) ? 0 : Math.floor(milliseconds / 1000);
};

// The Caddy wildcard certificate path: a literal `wildcard_.` prefix plus the
// domain. An empty DOMAIN leaves the trailing dot.
export const buildWildcardCertificatePath = (
  context: ServerContext,
): string => {
  const domain =
    parseEnvironmentFile(readIfExists(context.configEnv) ?? '').DOMAIN ?? '';
  return join(
    context.caddyAcmeDir,
    `wildcard_.${domain}`,
    `wildcard_.${domain}.crt`,
  );
};

// Days left on a certificate. A '' end date (missing or unparsable file)
// is null; otherwise the truncated day count.
export const readCertificateDaysLeft = (
  certificatePath: string,
  nowSeconds: number,
): number | null => {
  const endDateText = readCertificateEndDate(certificatePath);
  return endDateText === ''
    ? null
    : Math.trunc(
        (parseCertificateEndDateSeconds(endDateText) - nowSeconds) / 86400,
      );
};

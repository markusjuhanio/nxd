// core/dnsdist/certs.ts — wildcard-certificate helpers behind check-all,
// check-details and sync-dnsdist-cert: end date read, days-left count,
// Caddy ACME path.
import { X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { parseEnvironmentFile } from '../runtime/config.ts';
import { readIfExists } from '../runtime/fsx.ts';

// The certificate end date as text; '' on a missing or unparsable file.
// X509Certificate.validTo prints the same text openssl does.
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

// Days left on a certificate: '' end date → null, else the truncated
// day count.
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

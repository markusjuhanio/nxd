// core/lists/host.ts — canonical host reduction shared by the scan
// entries add path and the scam-scan intake. A URL contributes only
// its hostname; bare input must already be a plain host.
import { isIP } from 'node:net';

import { isValidDomainName } from '../pure/validate.ts';
import { NxdError } from '../runtime/errors.ts';

// The reduction to a canonical host happens before every other step.
// The fixed error text deliberately does not echo the submitted
// string.
export const canonicalScanHost = (input: string): string => {
  const trimmed = input.trim();
  let host: string;
  if (trimmed === '') {
    throw new NxdError('invalid', 'invalid domain or url');
  }

  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(trimmed)) {
    try {
      host = new URL(trimmed).hostname;
    } catch {
      throw new NxdError('invalid', 'invalid domain or url');
    }
  } else {
    host = trimmed;
  }

  host = host.toLowerCase().replace(/\.$/, '');
  const ipText =
    host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
  if (isIP(ipText) !== 0 || !isValidDomainName(host)) {
    throw new NxdError('invalid', 'invalid domain or url');
  }
  return host;
};

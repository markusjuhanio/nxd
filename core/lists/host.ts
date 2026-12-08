// core/lists/host.ts — canonical host reduction shared by the scan-entry
// add path and the scam-scan intake. A URL contributes only its hostname;
// bare input must already be a plain host.
import { isIP } from 'node:net';

import { isValidDomainName } from '../pure/validate.ts';
import { NxdError } from '../runtime/errors.ts';

// Reduce the input to a canonical host before every other step. The fixed
// error text deliberately does not echo the submitted string.
export const canonicalizeScanHost = (input: string): string => {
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
  const ipAddressText =
    host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
  if (isIP(ipAddressText) !== 0 || !isValidDomainName(host)) {
    throw new NxdError('invalid', 'invalid domain or url');
  }
  return host;
};

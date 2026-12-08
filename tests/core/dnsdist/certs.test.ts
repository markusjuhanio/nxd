// Tests for core/dnsdist/certs.ts — cert enddate/days readers.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  parseCertificateEndDateSeconds,
  readCertificateEndDate,
} from '../../../core/dnsdist/certs.ts';
import { makeCtx, TEST_CRT_PEM, X509_DATE } from '../../helpers.ts';

const NOW = new Date(2026, 10, 14, 12, 0, 0).getTime();

void test('readCertificateEndDate / parseCertificateEndDateSeconds', () => {
  // A real PEM through X509Certificate — validTo prints the same text
  // `openssl x509 -enddate` did.
  const { dir } = makeCtx({}, NOW);
  const crt = join(dir, 'x.crt');
  writeFileSync(crt, TEST_CRT_PEM);
  const end = readCertificateEndDate(crt);
  assert.equal(end, X509_DATE);
  // a parseable openssl-style date → epoch like GNU date -d
  assert.equal(
    parseCertificateEndDateSeconds('Nov  5 12:34:56 2026 GMT'),
    1793882096,
  );
  assert.equal(parseCertificateEndDateSeconds(end) > 0, true);
  // missing/garbage input → '' like the openssl error path
  assert.equal(readCertificateEndDate(join(dir, 'missing.crt')), '');
  writeFileSync(join(dir, 'bad.crt'), 'not a cert\n');
  assert.equal(readCertificateEndDate(join(dir, 'bad.crt')), '');
  assert.equal(parseCertificateEndDateSeconds('garbage'), 0);
});

// core/scamwatch/verdicts.ts — scam-scan verdict side: the brand seed
// table, the Devin structured-output contract, the fixed local candidate
// rule and the one-line summary. Pure data and rules; no I/O.
import { localYmd } from '../pure/format.ts';
import { sameOrBelow, validDomain } from '../pure/validate.ts';
import { NxdError } from '../runtime/errors.ts';

export interface ScanBrand {
  key: string;
  label: string;
  officialDomains: readonly string[];
}

export interface ScanOutput {
  asks_credentials: boolean;
  asks_payment: boolean;
  confidence: 'high' | 'low' | 'medium';
  copied_brand: string;
  evidence_summary: string;
  final_domain: string;
  official_domain: string;
  outcome: 'error' | 'legitimate' | 'scam' | 'unclear';
  scan_complete: boolean;
  uses_brand_identity: boolean;
}

export interface ScanEvaluation {
  brandKey: null | string;
  proposedLines: string[];
  reason: string;
  verdict: 'candidate' | 'rejected' | 'review';
}

// The stored scan result written once into each scan artifact; report
// views read it instead of recalculating. 'failed' covers error artifacts
// that never produced a ScanOutput.
export interface ScanStoredResult {
  outcome: ScanOutput['outcome'];
  reason: string;
  summary: string;
  verdict: ScanEvaluation['verdict'] | 'failed';
}

// Seed table for the first manual scanner. Official domains were verified
// from the brands' own pages during implementation; matching includes
// subdomains of these parent domains.
export const SCAM_BRANDS: readonly ScanBrand[] = [
  { key: 'aktia', label: 'Aktia', officialDomains: ['aktia.com', 'aktia.fi'] },
  {
    key: 'alandsbanken',
    label: 'Ålandsbanken',
    officialDomains: ['alandsbanken.fi'],
  },
  {
    key: 'danskebank',
    label: 'Danske Bank',
    officialDomains: ['danskebank.com', 'danskebank.fi'],
  },
  {
    key: 'dna',
    label: 'DNA',
    officialDomains: ['corporate.dna.fi', 'dna.fi'],
  },
  {
    key: 'elisa',
    label: 'Elisa',
    officialDomains: ['elisa.com', 'elisa.fi'],
  },
  { key: 'kela', label: 'Kela', officialDomains: ['kela.fi'] },
  {
    key: 'mobilepay',
    label: 'Vipps MobilePay',
    officialDomains: ['mobilepay.fi', 'vippsmobilepay.com'],
  },
  {
    key: 'nordea',
    label: 'Nordea',
    officialDomains: ['nordea.com', 'nordea.fi'],
  },
  { key: 'omasp', label: 'OmaSp', officialDomains: ['omasp.fi'] },
  { key: 'op', label: 'OP', officialDomains: ['op.fi'] },
  { key: 'poppankki', label: 'POP Pankki', officialDomains: ['poppankki.fi'] },
  { key: 'posti', label: 'Posti', officialDomains: ['posti.fi'] },
  { key: 'spankki', label: 'S-Pankki', officialDomains: ['s-pankki.fi'] },
  { key: 'telia', label: 'Telia', officialDomains: ['telia.fi'] },
  { key: 'tori', label: 'Tori', officialDomains: ['tori.fi'] },
  { key: 'traficom', label: 'Traficom', officialDomains: ['traficom.fi'] },
  { key: 'vero', label: 'Vero', officialDomains: ['vero.fi'] },
  { key: 'yle', label: 'Yle', officialDomains: ['yle.fi'] },
  { key: 'kanta', label: 'Kanta', officialDomains: ['kanta.fi'] },
  {
    key: 'omakanta',
    label: 'Oma Kanta',
    officialDomains: ['omakanta.kanta.fi'],
  },
  // international
  {
    key: 'aliexpress',
    label: 'AliExpress',
    officialDomains: ['aliexpress.com'],
  },
  {
    key: 'amazon',
    label: 'Amazon',
    officialDomains: ['amazon.com', 'amazon.de', 'amazon.co.uk'],
  },
  { key: 'apple', label: 'Apple', officialDomains: ['apple.com'] },
  { key: 'binance', label: 'Binance', officialDomains: ['binance.com'] },
  {
    key: 'coinbase',
    label: 'Coinbase',
    officialDomains: ['coinbase.com'],
  },
  { key: 'dhl', label: 'DHL', officialDomains: ['dhl.com', 'dhl.de'] },
  { key: 'dropbox', label: 'Dropbox', officialDomains: ['dropbox.com'] },
  {
    key: 'ebay',
    label: 'eBay',
    officialDomains: ['ebay.com', 'ebay.co.uk', 'ebay.de'],
  },
  {
    key: 'facebook',
    label: 'Facebook',
    officialDomains: ['facebook.com'],
  },
  { key: 'fedex', label: 'FedEx', officialDomains: ['fedex.com'] },
  { key: 'finnair', label: 'Finnair', officialDomains: ['finnair.com'] },
  {
    key: 'google',
    label: 'Google',
    officialDomains: ['google.com', 'google.fi'],
  },
  {
    key: 'instagram',
    label: 'Instagram',
    officialDomains: ['instagram.com'],
  },
  { key: 'kraken', label: 'Kraken', officialDomains: ['kraken.com'] },
  { key: 'ledger', label: 'Ledger', officialDomains: ['ledger.com'] },
  {
    key: 'linkedin',
    label: 'LinkedIn',
    officialDomains: ['linkedin.com'],
  },
  { key: 'mcafee', label: 'McAfee', officialDomains: ['mcafee.com'] },
  {
    key: 'microsoft',
    label: 'Microsoft',
    officialDomains: ['microsoft.com'],
  },
  { key: 'netflix', label: 'Netflix', officialDomains: ['netflix.com'] },
  { key: 'norton', label: 'Norton', officialDomains: ['norton.com'] },
  { key: 'paypal', label: 'PayPal', officialDomains: ['paypal.com'] },
  {
    key: 'postnord',
    label: 'PostNord',
    officialDomains: ['postnord.fi', 'postnord.com'],
  },
  { key: 'samsung', label: 'Samsung', officialDomains: ['samsung.com'] },
  { key: 'spotify', label: 'Spotify', officialDomains: ['spotify.com'] },
  {
    key: 'steam',
    label: 'Steam',
    officialDomains: ['steampowered.com', 'steamcommunity.com'],
  },
  { key: 'temu', label: 'Temu', officialDomains: ['temu.com'] },
  { key: 'trezor', label: 'Trezor', officialDomains: ['trezor.io'] },
  { key: 'ups', label: 'UPS', officialDomains: ['ups.com'] },
  {
    key: 'whatsapp',
    label: 'WhatsApp',
    officialDomains: ['whatsapp.com'],
  },
];

// True when the host is one of the seed brands' official domains (or a
// subdomain of one). Shared by scanPrecheck, background discovery and
// the scan-entries add guard.
export const officialScanHost = (host: string): boolean =>
  SCAM_BRANDS.some((brand) =>
    brand.officialDomains.some((official) => sameOrBelow(host, official)),
  );

export const asRecord = (value: unknown): null | Record<string, unknown> => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
};

export const scanText = (value: string): string =>
  Array.from(value, (ch) => {
    const code = ch.codePointAt(0) ?? 0;
    return code < 32 || code === 127 ? ' ' : ch;
  })
    .join('')
    .trim();

export const canonBrand = (value: string): string =>
  value
    .normalize('NFD')
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');

const invalidOutput = (field: string): never => {
  throw new NxdError('invalid', `devin structured output invalid: ${field}`);
};

const stringField = (obj: Record<string, unknown>, field: string): string => {
  const value = obj[field];
  if (typeof value !== 'string') {
    invalidOutput(field);
  }
  return value as string;
};

const boolField = (obj: Record<string, unknown>, field: string): boolean => {
  const value = obj[field];
  if (typeof value !== 'boolean') {
    invalidOutput(field);
  }
  return value as boolean;
};

const enumField = <T extends string>(
  obj: Record<string, unknown>,
  field: string,
  allowed: readonly T[],
): T => {
  const value = obj[field];
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    invalidOutput(field);
  }
  return value as T;
};

// Validate the whole structured object before any local rule consumes it.
// Wrong types are rejected; the scanner never guesses a missing value.
export const parseScanOutput = (value: unknown): ScanOutput => {
  const obj = asRecord(value);
  if (obj === null) {
    invalidOutput('object');
  }
  const rec = obj as Record<string, unknown>;
  return {
    asks_credentials: boolField(rec, 'asks_credentials'),
    asks_payment: boolField(rec, 'asks_payment'),
    confidence: enumField(rec, 'confidence', ['high', 'medium', 'low']),
    copied_brand: stringField(rec, 'copied_brand'),
    evidence_summary: stringField(rec, 'evidence_summary'),
    final_domain: stringField(rec, 'final_domain'),
    official_domain: stringField(rec, 'official_domain'),
    outcome: enumField(rec, 'outcome', [
      'scam',
      'legitimate',
      'unclear',
      'error',
    ]),
    scan_complete: boolField(rec, 'scan_complete'),
    uses_brand_identity: boolField(rec, 'uses_brand_identity'),
  };
};

// The candidate rule is deliberately fixed and local. Devin's output is
// evidence only; a proposed block needs high-confidence scam evidence for a
// known copied brand, a credential or payment ask, and a final domain that
// stayed inside the scanned domain and is not that brand's official domain.
export const evaluateScanOutput = (
  domain: string,
  output: ScanOutput,
  nowMs: number,
): ScanEvaluation => {
  const copied = canonBrand(output.copied_brand);
  const brand =
    SCAM_BRANDS.find(
      (b) => canonBrand(b.key) === copied || canonBrand(b.label) === copied,
    ) ?? null;
  const finalDomain = output.final_domain
    .trim()
    .toLowerCase()
    .replace(/\.$/, '');
  const finalValid = validDomain(finalDomain);

  if (finalValid && !sameOrBelow(finalDomain, domain)) {
    return {
      brandKey: brand?.key ?? null,
      proposedLines: [],
      reason: 'redirected away from the input domain',
      verdict: 'rejected',
    };
  }
  if (
    brand !== null &&
    finalValid &&
    brand.officialDomains.some((official) => sameOrBelow(finalDomain, official))
  ) {
    return {
      brandKey: brand.key,
      proposedLines: [],
      reason: 'final domain is an official domain',
      verdict: 'rejected',
    };
  }
  if (output.outcome === 'legitimate') {
    return {
      brandKey: brand?.key ?? null,
      proposedLines: [],
      reason: 'reported legitimate',
      verdict: 'rejected',
    };
  }
  const review = (reason: string): ScanEvaluation => ({
    brandKey: brand?.key ?? null,
    proposedLines: [],
    reason,
    verdict: 'review',
  });
  if (output.outcome !== 'scam') {
    return review('scan did not confirm scam');
  }
  if (output.confidence !== 'high') {
    return review('confidence is not high');
  }
  if (brand === null) {
    return review('copied brand is not in the seed table');
  }
  if (!output.uses_brand_identity) {
    return review('brand identity is not used');
  }
  if (!output.asks_credentials && !output.asks_payment) {
    return review('no credential or payment ask');
  }
  if (!finalValid) {
    return review('final domain is missing or invalid');
  }
  return {
    brandKey: brand.key,
    proposedLines: [
      `! ${localYmd(nowMs)} scan-domain ${brand.key}`,
      `||${domain}^`,
    ],
    reason: 'strong scam evidence',
    verdict: 'candidate',
  };
};

export const scanReviewSummary = (
  verdict: ScanEvaluation['verdict'],
  outcome: ScanOutput['outcome'],
): string => {
  if (verdict === 'candidate') {
    return 'strong scam signs found; auto-publishes a 7-day scan_entries block';
  }
  if (verdict === 'review') {
    return outcome === 'scam'
      ? 'possible scam signs found; manual review needed'
      : 'scan was unsure; manual review needed';
  }
  if (outcome === 'legitimate') {
    return 'no scam signs found; no block proposed';
  }
  return 'scan did not confirm a scam; no block proposed';
};

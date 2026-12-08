// core/scamwatch/verdicts.ts — scam-scan verdict side: the brand seed
// table, the Devin structured-output contract, the fixed local candidate
// rule and the one-line summary. Pure data and rules; no I/O.
import { formatLocalDate } from '../pure/format.ts';
import { isSameOrSubdomain, isValidDomainName } from '../pure/validate.ts';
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

// Brand seed table. Matching includes subdomains of these parent domains.
export const SCAM_BRANDS: readonly ScanBrand[] = [
  { key: 'aktia', label: 'Aktia', officialDomains: ['aktia.com', 'aktia.fi'] },
  {
    key: 'alandsbanken',
    label: 'Ålandsbanken',
    officialDomains: ['alandsbanken.fi'],
  },
  {
    key: 'aurinkomatkat',
    label: 'Aurinkomatkat',
    officialDomains: ['aurinkomatkat.fi'],
  },
  {
    key: 'biltema',
    label: 'Biltema',
    officialDomains: [
      'biltema.fi',
      'biltema.se',
      'biltema.no',
      'biltema.dk',
      'biltema.com',
    ],
  },
  { key: 'caruna', label: 'Caruna', officialDomains: ['caruna.fi'] },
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
  {
    key: 'fazer',
    label: 'Fazer',
    officialDomains: ['fazer.com', 'fazer.fi'],
  },
  { key: 'fennia', label: 'Fennia', officialDomains: ['fennia.fi'] },
  {
    key: 'fortum',
    label: 'Fortum',
    officialDomains: ['fortum.com', 'fortum.fi', 'fortum.se'],
  },
  {
    key: 'fsecure',
    label: 'F-Secure',
    officialDomains: ['f-secure.com'],
  },
  {
    key: 'gasum',
    label: 'Gasum',
    officialDomains: ['gasum.com', 'gasum.fi'],
  },
  {
    key: 'gigantti',
    label: 'Gigantti',
    officialDomains: ['gigantti.fi', 'gigantti.se'],
  },
  { key: 'kanta', label: 'Kanta', officialDomains: ['kanta.fi'] },
  {
    key: 'kcitymarket',
    label: 'K-Citymarket',
    officialDomains: ['k-citymarket.fi'],
  },
  { key: 'kela', label: 'Kela', officialDomains: ['kela.fi'] },
  {
    key: 'lahitapiola',
    label: 'LähiTapiola',
    officialDomains: ['lahitapiola.fi'],
  },
  {
    key: 'matkahuolto',
    label: 'Matkahuolto',
    officialDomains: ['matkahuolto.fi'],
  },
  {
    key: 'mehilainen',
    label: 'Mehiläinen',
    officialDomains: ['mehilainen.fi'],
  },
  { key: 'migri', label: 'Migri', officialDomains: ['migri.fi'] },
  {
    key: 'mobilepay',
    label: 'Vipps MobilePay',
    officialDomains: ['mobilepay.fi', 'vippsmobilepay.com'],
  },
  {
    key: 'neste',
    label: 'Neste',
    officialDomains: ['neste.com', 'neste.fi'],
  },
  { key: 'nokia', label: 'Nokia', officialDomains: ['nokia.com'] },
  {
    key: 'nordea',
    label: 'Nordea',
    officialDomains: ['nordea.com', 'nordea.fi'],
  },
  {
    key: 'nordnet',
    label: 'Nordnet',
    officialDomains: [
      'nordnet.se',
      'nordnet.fi',
      'nordnet.no',
      'nordnet.dk',
      'nordnetab.com',
    ],
  },
  {
    key: 'omakanta',
    label: 'Oma Kanta',
    officialDomains: ['omakanta.kanta.fi'],
  },
  { key: 'omasp', label: 'OmaSp', officialDomains: ['omasp.fi'] },
  {
    key: 'onnibus',
    label: 'Onnibus',
    officialDomains: ['onnibus.com', 'onnibus.fi'],
  },
  { key: 'op', label: 'OP', officialDomains: ['op.fi', 'osuuspankki.fi'] },
  { key: 'poliisi', label: 'Poliisi', officialDomains: ['poliisi.fi'] },
  { key: 'poppankki', label: 'POP Pankki', officialDomains: ['poppankki.fi'] },
  { key: 'posti', label: 'Posti', officialDomains: ['posti.fi'] },
  { key: 'rovio', label: 'Rovio', officialDomains: ['rovio.com'] },
  {
    key: 'saastopankki',
    label: 'Säästöpankki',
    officialDomains: ['saastopankki.fi', 'sp.fi'],
  },
  {
    key: 'smarket',
    label: 'S-market',
    officialDomains: ['s-market.fi'],
  },
  { key: 'spankki', label: 'S-Pankki', officialDomains: ['s-pankki.fi'] },
  {
    key: 'st1',
    label: 'St1',
    officialDomains: ['st1.fi', 'st1.se', 'st1.no'],
  },
  {
    key: 'stockmann',
    label: 'Stockmann',
    officialDomains: ['stockmann.com', 'stockmann.fi'],
  },
  {
    key: 'supercell',
    label: 'Supercell',
    officialDomains: ['supercell.com'],
  },
  { key: 'teboil', label: 'Teboil', officialDomains: ['teboil.fi'] },
  { key: 'telia', label: 'Telia', officialDomains: ['telia.fi'] },
  {
    key: 'tokmanni',
    label: 'Tokmanni',
    officialDomains: ['tokmanni.fi'],
  },
  { key: 'tori', label: 'Tori', officialDomains: ['tori.fi'] },
  { key: 'traficom', label: 'Traficom', officialDomains: ['traficom.fi'] },
  {
    key: 'veikkaus',
    label: 'Veikkaus',
    officialDomains: ['veikkaus.fi'],
  },
  {
    key: 'verkkokauppa',
    label: 'Verkkokauppa',
    officialDomains: ['verkkokauppa.com'],
  },
  { key: 'vero', label: 'Vero', officialDomains: ['vero.fi'] },
  { key: 'vr', label: 'VR', officialDomains: ['vr.fi'] },
  {
    key: 'withsecure',
    label: 'WithSecure',
    officialDomains: ['withsecure.com'],
  },
  { key: 'wolt', label: 'Wolt', officialDomains: ['wolt.com'] },
  { key: 'yle', label: 'Yle', officialDomains: ['yle.fi'] },
  // international
  {
    key: 'adobe',
    label: 'Adobe',
    officialDomains: ['adobe.com'],
  },
  {
    key: 'airbnb',
    label: 'Airbnb',
    officialDomains: [
      'airbnb.com',
      'airbnb.fi',
      'airbnb.se',
      'airbnb.no',
      'airbnb.dk',
      'airbnb.de',
      'airbnb.co.uk',
    ],
  },
  {
    key: 'aldi',
    label: 'Aldi',
    officialDomains: [
      'aldi.com',
      'aldi.dk',
      'aldi.de',
      'aldi.co.uk',
      'aldi-sued.de',
      'aldi-nord.de',
    ],
  },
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
  { key: 'asos', label: 'ASOS', officialDomains: ['asos.com'] },
  { key: 'asus', label: 'ASUS', officialDomains: ['asus.com'] },
  { key: 'att', label: 'AT&T', officialDomains: ['att.com'] },
  { key: 'avanza', label: 'Avanza', officialDomains: ['avanza.se'] },
  { key: 'avast', label: 'Avast', officialDomains: ['avast.com'] },
  { key: 'avg', label: 'AVG', officialDomains: ['avg.com'] },
  {
    key: 'bestbuy',
    label: 'Best Buy',
    officialDomains: ['bestbuy.com', 'bestbuy.ca'],
  },
  { key: 'binance', label: 'Binance', officialDomains: ['binance.com'] },
  { key: 'booking', label: 'Booking.com', officialDomains: ['booking.com'] },
  { key: 'bosch', label: 'Bosch', officialDomains: ['bosch.com'] },
  { key: 'bybit', label: 'Bybit', officialDomains: ['bybit.com'] },
  {
    key: 'circlek',
    label: 'Circle K',
    officialDomains: ['circlek.com', 'circlek.se', 'circlek.no', 'circlek.dk'],
  },
  { key: 'cmacgm', label: 'CMA CGM', officialDomains: ['cma-cgm.com'] },
  {
    key: 'coinbase',
    label: 'Coinbase',
    officialDomains: ['coinbase.com'],
  },
  { key: 'correos', label: 'Correos', officialDomains: ['correos.es'] },
  {
    key: 'costco',
    label: 'Costco',
    officialDomains: ['costco.com', 'costco.co.uk', 'costco.se'],
  },
  { key: 'cryptocom', label: 'Crypto.com', officialDomains: ['crypto.com'] },
  {
    key: 'deliveroo',
    label: 'Deliveroo',
    officialDomains: [
      'deliveroo.co.uk',
      'deliveroo.com',
      'deliveroo.fi',
      'deliveroo.fr',
    ],
  },
  { key: 'dhl', label: 'DHL', officialDomains: ['dhl.com', 'dhl.de'] },
  {
    key: 'disney',
    label: 'Disney+',
    officialDomains: ['disney.com', 'disneyplus.com'],
  },
  {
    key: 'dnb',
    label: 'DNB',
    officialDomains: ['dnb.no', 'dnb.se', 'dnb.dk'],
  },
  {
    key: 'dpd',
    label: 'DPD',
    officialDomains: ['dpd.com', 'dpd.fi', 'dpd.de', 'dpd.co.uk'],
  },
  { key: 'dropbox', label: 'Dropbox', officialDomains: ['dropbox.com'] },
  {
    key: 'dyson',
    label: 'Dyson',
    officialDomains: [
      'dyson.com',
      'dyson.se',
      'dyson.no',
      'dyson.dk',
      'dyson.de',
    ],
  },
  { key: 'easyjet', label: 'easyJet', officialDomains: ['easyjet.com'] },
  {
    key: 'ebay',
    label: 'eBay',
    officialDomains: ['ebay.com', 'ebay.co.uk', 'ebay.de'],
  },
  { key: 'etoro', label: 'eToro', officialDomains: ['etoro.com'] },
  { key: 'evri', label: 'Evri', officialDomains: ['evri.com'] },
  {
    key: 'expedia',
    label: 'Expedia',
    officialDomains: [
      'expedia.com',
      'expedia.fi',
      'expedia.se',
      'expedia.no',
      'expedia.dk',
      'expedia.de',
      'expedia.co.uk',
    ],
  },
  {
    key: 'expressvpn',
    label: 'ExpressVPN',
    officialDomains: ['expressvpn.com'],
  },
  {
    key: 'facebook',
    label: 'Facebook',
    officialDomains: ['facebook.com'],
  },
  { key: 'fedex', label: 'FedEx', officialDomains: ['fedex.com'] },
  { key: 'finnair', label: 'Finnair', officialDomains: ['finnair.com'] },
  {
    key: 'foodora',
    label: 'foodora',
    officialDomains: [
      'foodora.fi',
      'foodora.se',
      'foodora.no',
      'foodora.at',
      'foodora.hu',
    ],
  },
  { key: 'glovo', label: 'Glovo', officialDomains: ['glovoapp.com'] },
  {
    key: 'gls',
    label: 'GLS',
    officialDomains: ['gls-group.eu', 'gls-pakete.de', 'gls-italy.com'],
  },
  {
    key: 'google',
    label: 'Google',
    officialDomains: ['google.com', 'google.fi'],
  },
  {
    key: 'handelsbanken',
    label: 'Handelsbanken',
    officialDomains: [
      'handelsbanken.com',
      'handelsbanken.se',
      'handelsbanken.no',
      'handelsbanken.fi',
      'handelsbanken.co.uk',
    ],
  },
  {
    key: 'hapaglloyd',
    label: 'Hapag-Lloyd',
    officialDomains: ['hapag-lloyd.com'],
  },
  { key: 'hm', label: 'H&M', officialDomains: ['hm.com'] },
  { key: 'hp', label: 'HP', officialDomains: ['hp.com'] },
  { key: 'huawei', label: 'Huawei', officialDomains: ['huawei.com'] },
  {
    key: 'ikea',
    label: 'IKEA',
    officialDomains: [
      'ikea.com',
      'ikea.fi',
      'ikea.se',
      'ikea.no',
      'ikea.dk',
      'ikea.de',
    ],
  },
  {
    key: 'instagram',
    label: 'Instagram',
    officialDomains: ['instagram.com'],
  },
  {
    key: 'kaspersky',
    label: 'Kaspersky',
    officialDomains: ['kaspersky.com'],
  },
  { key: 'klarna', label: 'Klarna', officialDomains: ['klarna.com'] },
  { key: 'kraken', label: 'Kraken', officialDomains: ['kraken.com'] },
  {
    key: 'laposte',
    label: 'La Poste',
    officialDomains: ['laposte.fr', 'laposte.com'],
  },
  {
    key: 'lastpass',
    label: 'LastPass',
    officialDomains: ['lastpass.com'],
  },
  { key: 'ledger', label: 'Ledger', officialDomains: ['ledger.com'] },
  { key: 'lenovo', label: 'Lenovo', officialDomains: ['lenovo.com'] },
  {
    key: 'lidl',
    label: 'Lidl',
    officialDomains: [
      'lidl.com',
      'lidl.fi',
      'lidl.se',
      'lidl.dk',
      'lidl.no',
      'lidl.de',
      'lidl.co.uk',
    ],
  },
  {
    key: 'linkedin',
    label: 'LinkedIn',
    officialDomains: ['linkedin.com'],
  },
  {
    key: 'lycamobile',
    label: 'Lycamobile',
    officialDomains: [
      'lycamobile.com',
      'lycamobile.se',
      'lycamobile.no',
      'lycamobile.dk',
      'lycamobile.de',
      'lycamobile.co.uk',
    ],
  },
  { key: 'maersk', label: 'Maersk', officialDomains: ['maersk.com'] },
  {
    key: 'marksandspencer',
    label: 'Marks & Spencer',
    officialDomains: ['marksandspencer.com'],
  },
  { key: 'mcafee', label: 'McAfee', officialDomains: ['mcafee.com'] },
  {
    key: 'mediamarkt',
    label: 'MediaMarkt',
    officialDomains: [
      'mediamarkt.com',
      'mediamarkt.de',
      'mediamarkt.se',
      'mediamarkt.fi',
    ],
  },
  {
    key: 'metamask',
    label: 'MetaMask',
    officialDomains: ['metamask.io', 'metamask.com'],
  },
  {
    key: 'microsoft',
    label: 'Microsoft',
    officialDomains: ['microsoft.com'],
  },
  { key: 'monzo', label: 'Monzo', officialDomains: ['monzo.com'] },
  { key: 'n26', label: 'N26', officialDomains: ['n26.com'] },
  {
    key: 'nespresso',
    label: 'Nespresso',
    officialDomains: ['nespresso.com'],
  },
  { key: 'netflix', label: 'Netflix', officialDomains: ['netflix.com'] },
  {
    key: 'nintendo',
    label: 'Nintendo',
    officialDomains: ['nintendo.com'],
  },
  {
    key: 'nordvpn',
    label: 'NordVPN',
    officialDomains: ['nordvpn.com'],
  },
  { key: 'norton', label: 'Norton', officialDomains: ['norton.com'] },
  {
    key: 'o2',
    label: 'O2',
    officialDomains: ['o2.co.uk', 'o2.de'],
  },
  {
    key: 'omio',
    label: 'Omio',
    officialDomains: ['omio.com', 'goeuro.com'],
  },
  {
    key: 'oracle',
    label: 'Oracle',
    officialDomains: ['oracle.com', 'oracle.fi'],
  },
  { key: 'paypal', label: 'PayPal', officialDomains: ['paypal.com'] },
  {
    key: 'philips',
    label: 'Philips',
    officialDomains: ['philips.com', 'philips.fi', 'philips.se', 'philips.de'],
  },
  {
    key: 'playstation',
    label: 'PlayStation',
    officialDomains: ['playstation.com'],
  },
  { key: 'plus500', label: 'Plus500', officialDomains: ['plus500.com'] },
  {
    key: 'postnord',
    label: 'PostNord',
    officialDomains: ['postnord.fi', 'postnord.com'],
  },
  { key: 'revolut', label: 'Revolut', officialDomains: ['revolut.com'] },
  {
    key: 'roblox',
    label: 'Roblox',
    officialDomains: ['roblox.com'],
  },
  {
    key: 'royalmail',
    label: 'Royal Mail',
    officialDomains: ['royalmail.com'],
  },
  { key: 'ryanair', label: 'Ryanair', officialDomains: ['ryanair.com'] },
  { key: 'samsung', label: 'Samsung', officialDomains: ['samsung.com'] },
  {
    key: 'seb',
    label: 'SEB',
    officialDomains: [
      'seb.se',
      'seb.fi',
      'seb.no',
      'seb.dk',
      'seb.lv',
      'seb.ee',
      'seb.lt',
      'sebgroup.com',
    ],
  },
  {
    key: 'shein',
    label: 'Shein',
    officialDomains: ['shein.com', 'shein.co.uk', 'shein.de', 'shein.se'],
  },
  { key: 'siemens', label: 'Siemens', officialDomains: ['siemens.com'] },
  {
    key: 'skyscanner',
    label: 'Skyscanner',
    officialDomains: [
      'skyscanner.net',
      'skyscanner.fi',
      'skyscanner.se',
      'skyscanner.no',
      'skyscanner.dk',
      'skyscanner.de',
      'skyscanner.co.uk',
    ],
  },
  {
    key: 'snapchat',
    label: 'Snapchat',
    officialDomains: ['snapchat.com'],
  },
  { key: 'sony', label: 'Sony', officialDomains: ['sony.com'] },
  { key: 'spotify', label: 'Spotify', officialDomains: ['spotify.com'] },
  {
    key: 'steam',
    label: 'Steam',
    officialDomains: ['steampowered.com', 'steamcommunity.com'],
  },
  {
    key: 'swedbank',
    label: 'Swedbank',
    officialDomains: [
      'swedbank.se',
      'swedbank.fi',
      'swedbank.no',
      'swedbank.com',
      'swedbank.us',
    ],
  },
  {
    key: 'swish',
    label: 'Swish',
    officialDomains: ['swish.nu', 'getswish.se'],
  },
  {
    key: 'systembolaget',
    label: 'Systembolaget',
    officialDomains: ['systembolaget.se'],
  },
  {
    key: 'talktalk',
    label: 'TalkTalk',
    officialDomains: ['talktalk.co.uk'],
  },
  { key: 'temu', label: 'Temu', officialDomains: ['temu.com'] },
  { key: 'tiktok', label: 'TikTok', officialDomains: ['tiktok.com'] },
  {
    key: 'tmobile',
    label: 'T-Mobile',
    officialDomains: ['t-mobile.com', 't-mobile.de'],
  },
  {
    key: 'trainline',
    label: 'Trainline',
    officialDomains: ['thetrainline.com', 'trainline.com', 'trainline.eu'],
  },
  { key: 'trezor', label: 'Trezor', officialDomains: ['trezor.io'] },
  { key: 'uber', label: 'Uber', officialDomains: ['uber.com'] },
  { key: 'ups', label: 'UPS', officialDomains: ['ups.com'] },
  {
    key: 'verizon',
    label: 'Verizon',
    officialDomains: ['verizon.com'],
  },
  {
    key: 'vinted',
    label: 'Vinted',
    officialDomains: [
      'vinted.com',
      'vinted.fi',
      'vinted.se',
      'vinted.dk',
      'vinted.de',
      'vinted.co.uk',
    ],
  },
  {
    key: 'virginmedia',
    label: 'Virgin Media',
    officialDomains: ['virginmedia.com'],
  },
  {
    key: 'vodafone',
    label: 'Vodafone',
    officialDomains: ['vodafone.com', 'vodafone.co.uk', 'vodafone.de'],
  },
  { key: 'walmart', label: 'Walmart', officialDomains: ['walmart.com'] },
  {
    key: 'whatsapp',
    label: 'WhatsApp',
    officialDomains: ['whatsapp.com'],
  },
  { key: 'wizzair', label: 'Wizz Air', officialDomains: ['wizzair.com'] },
  { key: 'xbox', label: 'Xbox', officialDomains: ['xbox.com'] },
  { key: 'xfinity', label: 'Xfinity', officialDomains: ['xfinity.com'] },
  {
    key: 'xiaomi',
    label: 'Xiaomi',
    officialDomains: ['mi.com', 'xiaomi.com'],
  },
  { key: 'youtube', label: 'YouTube', officialDomains: ['youtube.com'] },
  {
    key: 'zalando',
    label: 'Zalando',
    officialDomains: [
      'zalando.com',
      'zalando.fi',
      'zalando.se',
      'zalando.no',
      'zalando.dk',
      'zalando.de',
      'zalando.co.uk',
    ],
  },
];

// True when the host is one of the seed brands' official domains (or a
// subdomain of one). Shared by scanPrecheck, background discovery and
// the scan-entries add guard.
export const officialScanHost = (host: string): boolean =>
  SCAM_BRANDS.some((brand) =>
    brand.officialDomains.some((officialDomain) =>
      isSameOrSubdomain(host, officialDomain),
    ),
  );

export const asObject = (value: unknown): null | Record<string, unknown> => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
};

export const cleanScanText = (value: string): string =>
  Array.from(value, (character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint < 32 || codePoint === 127 ? ' ' : character;
  })
    .join('')
    .trim();

export const canonicalBrand = (value: string): string =>
  value
    .normalize('NFD')
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');

const invalidScanOutput = (field: string): never => {
  throw new NxdError('invalid', `devin structured output invalid: ${field}`);
};

const stringField = (
  record: Record<string, unknown>,
  field: string,
): string => {
  const value = record[field];
  if (typeof value !== 'string') {
    invalidScanOutput(field);
  }
  return value as string;
};

const boolField = (record: Record<string, unknown>, field: string): boolean => {
  const value = record[field];
  if (typeof value !== 'boolean') {
    invalidScanOutput(field);
  }
  return value as boolean;
};

const enumField = <T extends string>(
  record: Record<string, unknown>,
  field: string,
  allowed: readonly T[],
): T => {
  const value = record[field];
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    invalidScanOutput(field);
  }
  return value as T;
};

// Validate the whole structured object before any local rule consumes it.
// Wrong types are rejected; the scanner never guesses a missing value.
export const parseScanOutput = (value: unknown): ScanOutput => {
  const record = asObject(value);
  if (record === null) {
    return invalidScanOutput('object');
  }
  return {
    asks_credentials: boolField(record, 'asks_credentials'),
    asks_payment: boolField(record, 'asks_payment'),
    confidence: enumField(record, 'confidence', ['high', 'medium', 'low']),
    copied_brand: stringField(record, 'copied_brand'),
    evidence_summary: stringField(record, 'evidence_summary'),
    final_domain: stringField(record, 'final_domain'),
    official_domain: stringField(record, 'official_domain'),
    outcome: enumField(record, 'outcome', [
      'scam',
      'legitimate',
      'unclear',
      'error',
    ]),
    scan_complete: boolField(record, 'scan_complete'),
    uses_brand_identity: boolField(record, 'uses_brand_identity'),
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
  const copiedBrand = canonicalBrand(output.copied_brand);
  const brand =
    SCAM_BRANDS.find(
      (seed) =>
        canonicalBrand(seed.key) === copiedBrand ||
        canonicalBrand(seed.label) === copiedBrand,
    ) ?? null;
  const finalDomain = output.final_domain
    .trim()
    .toLowerCase()
    .replace(/\.$/, '');
  const finalDomainValid = isValidDomainName(finalDomain);

  if (finalDomainValid && !isSameOrSubdomain(finalDomain, domain)) {
    return {
      brandKey: brand?.key ?? null,
      proposedLines: [],
      reason: 'redirected away from the input domain',
      verdict: 'rejected',
    };
  }

  if (
    brand !== null &&
    finalDomainValid &&
    brand.officialDomains.some((officialDomain) =>
      isSameOrSubdomain(finalDomain, officialDomain),
    )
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

  const reviewResult = (reason: string): ScanEvaluation => ({
    brandKey: brand?.key ?? null,
    proposedLines: [],
    reason,
    verdict: 'review',
  });

  if (output.outcome !== 'scam') {
    return reviewResult('scan did not confirm scam');
  }
  if (output.confidence !== 'high') {
    return reviewResult('confidence is not high');
  }
  if (brand === null) {
    return reviewResult('copied brand is not in the seed table');
  }
  if (!output.uses_brand_identity) {
    return reviewResult('brand identity is not used');
  }
  if (!output.asks_credentials && !output.asks_payment) {
    return reviewResult('no credential or payment ask');
  }
  if (!finalDomainValid) {
    return reviewResult('final domain is missing or invalid');
  }

  return {
    brandKey: brand.key,
    proposedLines: [
      `! ${formatLocalDate(nowMs)} scan-domain ${brand.key}`,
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

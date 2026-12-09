// Validation helpers shared by commands, the API and browser-safe code.
// This file must not import node: modules.

// A short internal name: lowercase letters and digits only.
export const NAME_PATTERN = /^[a-z0-9]+$/;
// An account id starts with a letter and is 2–16 characters long.
export const ACCOUNT_ID_PATTERN = /^[a-z][a-z0-9]{1,15}$/;
// A user name starts with a letter and is at most 16 characters long.
export const USER_NAME_PATTERN = /^[a-z][a-z0-9]{0,15}$/;
// Decimal digits only.
export const DIGITS_PATTERN = /^[0-9]+$/;
// Domain labels before the final dot are 1–63 characters. The final label
// is 2–63 characters. No label starts or ends with a hyphen.
export const DOMAIN_NAME_PATTERN =
  /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])$/;
// A generated profile download path is `p-` plus 16 or 32 hex characters.
export const DOWNLOAD_PATH_PATTERN = /^p-(?:[0-9a-f]{16}|[0-9a-f]{32})$/;
// A profile SNI starts with 16 or 32 hex characters before the domain part.
export const PROFILE_SNI_PREFIX_PATTERN = /^(?:[0-9a-f]{16}|[0-9a-f]{32})\./;
// contact shape: simple email — no spaces, quotes or backslashes on
// either side of the @.
export const CONTACT_PATTERN = /^[^\s"\\]+@[^\s"\\]+$/;
// control characters (C0 controls and DEL). \s alone misses bytes
// like ESC.
export const CONTROL_CHARACTERS_PATTERN = /[^\x20-\x7e\u0080-\uffff]/;

export const isValidName = (name: string): boolean => {
  return NAME_PATTERN.test(name);
};

// A domain name must match the label rules and fit the 253-character DNS
// name limit.
export const isValidDomainName = (domainName: string): boolean => {
  return domainName.length <= 253 && DOMAIN_NAME_PATTERN.test(domainName);
};

// True when the host is the parent domain itself or one of its subdomains.
export const isSameOrSubdomain = (
  hostName: string,
  parentDomainName: string,
): boolean =>
  hostName === parentDomainName || hostName.endsWith(`.${parentDomainName}`);

// Match a host against one exact-name rule or one include-subdomains rule.
export const hostMatchesNameRule = (
  hostName: string,
  ruleName: string,
  includeSubdomains: boolean,
): boolean =>
  includeSubdomains
    ? isSameOrSubdomain(hostName, ruleName)
    : hostName === ruleName;

export const isValidAccountId = (accountId: string): boolean => {
  return ACCOUNT_ID_PATTERN.test(accountId);
};

// A partner id uses the account-id shape.
export const isValidPartnerId = (partnerId: string): boolean => {
  return ACCOUNT_ID_PATTERN.test(partnerId);
};

export const isValidUserName = (userName: string): boolean => {
  return USER_NAME_PATTERN.test(userName);
};

export const isValidQpsLimit = (limit: string): boolean => {
  // The queries-per-second value is stored in an unsigned 32-bit field in
  // the cdb database. Larger values would wrap around, so reject them.
  return DIGITS_PATTERN.test(limit) && Number(limit) <= 0xffffffff;
};

export const isValidDownloadPath = (downloadPath: string): boolean => {
  return DOWNLOAD_PATH_PATTERN.test(downloadPath);
};

export const isValidProfileSni = (hostName: string): boolean => {
  return (
    PROFILE_SNI_PREFIX_PATTERN.test(hostName) && isValidDomainName(hostName)
  );
};

// Parse a decimal integer for exact comparisons. Leading zeros are decimal:
// '010' is 10 and '08' is 8. Return null for non-digits and values above
// signed int64. Return bigint so large values stay exact.
const INT64_MAX = 9223372036854775807n;
export const parseInt64 = (text: string): bigint | null => {
  if (!/^[0-9]+$/.test(text)) {
    return null;
  }
  const parsedValue = BigInt(text);
  return parsedValue > INT64_MAX ? null : parsedValue;
};

// Parse `off` or a decimal minute count from 1 to 60. Leading zeros are
// decimal: '010' is 10 minutes and '08' is 8 minutes.
export const parseDebugMinutes = (text: string): number | 'off' | null => {
  if (text === 'off') {
    return 'off';
  }
  if (!DIGITS_PATTERN.test(text)) {
    return null;
  }
  const minutes = Number(text);
  return minutes < 1 || minutes > 60 ? null : minutes;
};

export interface ParsedOwnDomain {
  kind: 'exact' | 'regex';
  // The normalized domain name: lowercase, no trailing dot, no `*.` prefix.
  name: string;
  // Regex text produced for a regex rule; exact rules use the bare domain.
  pattern: string;
}

// Lowercase the input and remove one trailing dot. A leading `*.` means a
// regex rule.
export const parseOwnDomain = (input: string): ParsedOwnDomain | null => {
  let domainName = input.toLowerCase();
  if (domainName.endsWith('.')) {
    domainName = domainName.slice(0, -1);
  }

  let kind: ParsedOwnDomain['kind'] = 'exact';
  if (domainName.startsWith('*.')) {
    kind = 'regex';
    domainName = domainName.slice(2);
  }

  if (!isValidDomainName(domainName)) {
    return null;
  }

  return {
    kind,
    name: domainName,
    pattern:
      kind === 'regex'
        ? `(\\.|^)${domainName.replace(/\./g, '\\.')}$`
        : domainName,
  };
};

// Format a rule for display: regex rules print as `*.name`, exact rules as
// the bare name.
export const formatOwnDomain = (
  kind: ParsedOwnDomain['kind'],
  name: string,
): string => (kind === 'regex' ? `*.${name}` : name);

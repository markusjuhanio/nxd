import { UserRole } from '../../api/auth/tables/logins.ts';

export const NAME_PATTERN = /^[a-z0-9]+$/;
export const ACCOUNT_ID_PATTERN = /^[a-z][a-z0-9]{1,15}$/;
export const USER_NAME_PATTERN = /^[a-z][a-z0-9]{0,15}$/;
export const DIGITS_PATTERN = /^[0-9]+$/;
const DOMAIN_NAME_PATTERN =
  /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])$/;
const DOWNLOAD_PATH_PATTERN = /^p-(?:[0-9a-f]{16}|[0-9a-f]{32})$/;
const PROFILE_SNI_PREFIX_PATTERN = /^(?:[0-9a-f]{16}|[0-9a-f]{32})\./;
export const CONTACT_PATTERN = /^[^\s"\\]+@[^\s"\\]+$/;
// C0 controls and DEL, which \s alone misses.
export const CONTROL_CHARACTERS_PATTERN = /[^\x20-\x7e\u0080-\uffff]/;

export const isValidEmail = (email: string): boolean => {
  return email.length <= 254 && CONTACT_PATTERN.test(email.toLowerCase());
};

export const isValidName = (name: string): boolean => {
  return NAME_PATTERN.test(name);
};

export const isValidDomainName = (domainName: string): boolean => {
  return domainName.length <= 253 && DOMAIN_NAME_PATTERN.test(domainName);
};

export const isValidRole = (role: string): boolean => {
  return Object.values(UserRole).includes(role);
};

export const hostMatchesNameRule = (
  hostName: string,
  ruleName: string,
  includeSubdomains: boolean,
): boolean => {
  if (!includeSubdomains) {
    return hostName === ruleName;
  }
  return hostName === ruleName || hostName.endsWith(`.${ruleName}`);
};

export const isValidAccountId = (accountId: string): boolean => {
  return ACCOUNT_ID_PATTERN.test(accountId);
};

export const isValidPartnerId = (partnerId: string): boolean => {
  return ACCOUNT_ID_PATTERN.test(partnerId);
};

export const isValidUserName = (userName: string): boolean => {
  return USER_NAME_PATTERN.test(userName);
};

export const isValidQpsLimit = (limit: string): boolean => {
  // stored as uint32 in cdb; larger values would wrap.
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

// leading zeros are decimal; values above signed int64 return null.
const INT64_MAX = 9223372036854775807n;
export const parseInt64 = (text: string): bigint | null => {
  if (!DIGITS_PATTERN.test(text)) {
    return null;
  }
  const parsedValue = BigInt(text);
  if (parsedValue > INT64_MAX) {
    return null;
  }
  return parsedValue;
};

export const parseDebugMinutes = (text: string): number | 'off' | null => {
  if (text === 'off') {
    return 'off';
  }
  if (!DIGITS_PATTERN.test(text)) {
    return null;
  }
  const minutes = Number(text);
  if (minutes < 1 || minutes > 60) {
    return null;
  }
  return minutes;
};

export interface ParsedOwnDomain {
  kind: 'exact' | 'regex';
  name: string;
  pattern: string;
}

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

  let pattern = domainName;
  if (kind === 'regex') {
    pattern = `(\\.|^)${domainName.replace(/\./g, '\\.')}$`;
  }

  return {
    kind,
    name: domainName,
    pattern,
  };
};

export const formatOwnDomain = (
  kind: ParsedOwnDomain['kind'],
  name: string,
): string => {
  if (kind === 'regex') {
    return `*.${name}`;
  }
  return name;
};

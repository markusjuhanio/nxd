// Name and value validation shared by commands/, the API and the clients.
// Every pattern names the bash helper it ports (ts-core migration → core/pure).
// Pure: no node: imports — safe for the browser clients and the API.

// (valid_name) — profile and account-name style.
const NAME_RE = /^[a-z0-9]+$/;
// full user id argument (acct_name).
const USER_ID_RE = /^[a-z0-9_]+$/;
// rate-limit target: user id, "@account" or "ip"-style bare word.
const RATE_LIMIT_TARGET_RE = /^@?[a-z0-9_]+$/;
// account id: starts with a letter, 2–16 chars.
const ACCOUNT_ID_RE = /^[a-z][a-z0-9]{1,15}$/;
// user name part (before the "_"): starts with a letter, max 16 chars.
const USER_NAME_RE = /^[a-z][a-z0-9]{0,15}$/;
// qps limit.
const QPS_RE = /^[0-9]+$/;
// domain labels; the TLD is a full label too — 2–63 chars, no edge hyphen.
const DOMAIN_RE =
  /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])$/;
// the generated profile download-path shape (profiles/lifecycle.ts)
// — 16 hex for new credentials, 32 hex for F4-era store rows
const DL_PATH_RE = /^p-(?:[0-9a-f]{16}|[0-9a-f]{32})$/;
// the store's profile SNI shape: <16-or-32 hex> + '.' + a domain
const PROFILE_SNI_PREFIX_RE = /^(?:[0-9a-f]{16}|[0-9a-f]{32})\./;

export const validName = (s: string): boolean => {
  return NAME_RE.test(s);
};

// the domain argument — same pattern as DOMAIN_RE above, plus the
// 253-char wire/text name limit.
export const validDomain = (s: string): boolean => {
  return s.length <= 253 && DOMAIN_RE.test(s);
};

// host equals the domain or sits below it (`a.b.example.com` is below
// `example.com`) — the match rule for "and below" list entries.
export const sameOrBelow = (domain: string, parent: string): boolean =>
  domain === parent || domain.endsWith(`.${parent}`);

export const validUserId = (s: string): boolean => {
  return USER_ID_RE.test(s);
};

export const validRateLimitTarget = (s: string): boolean => {
  return RATE_LIMIT_TARGET_RE.test(s);
};

export const validAccountId = (s: string): boolean => {
  return ACCOUNT_ID_RE.test(s);
};

export const validUserName = (s: string): boolean => {
  return USER_NAME_RE.test(s);
};

export const validQps = (s: string): boolean => {
  // qps lands in a u32 cdb field — reject what '>>> 0' would wrap
  return QPS_RE.test(s) && Number(s) <= 0xffffffff;
};

export const validDlPath = (s: string): boolean => {
  return DL_PATH_RE.test(s);
};

export const validProfileSni = (s: string): boolean => {
  return PROFILE_SNI_PREFIX_RE.test(s) && validDomain(s);
};

// bash `[ ]` integer
// compares (-eq -gt -ge …) are DECIMAL strtoimax(…,10), not $(( ))
// arithmetic: '010' is 10 and '08' is 8 (verified on bash 3.2). A value
// past int64 makes the test error (exit 2 → false in &&/||/if), mirrored
// by null. Returns the value as bigint so compares stay exact.
const INT64_MAX = 9223372036854775807n;
export const bashTestInt = (s: string): bigint | null => {
  if (!/^[0-9]+$/.test(s)) {
    return null;
  }
  const v = BigInt(s);
  return v > INT64_MAX ? null : v;
};

// "off" or a minute count
// 1–60 (decimal like the [ -ge/-le ] range check). The bash $(( ARG * 60 ))
// octal quirk is dropped on purpose (decision 2026-11-17 Q3): a leading-zero
// value is decimal — '010' is 10 minutes, '08'/'09' are plain 8/9.
export const parseDebugMinutes = (s: string): number | 'off' | null => {
  if (s === 'off') {
    return 'off';
  }
  if (!QPS_RE.test(s)) {
    return null;
  }
  const n = Number(s);
  return n < 1 || n > 60 ? null : n;
};

// (own_parse) — lowercases, strips one trailing dot
// "*." prefix means the regex kind stored in own_domains.
export interface OwnDomain {
  kind: 'exact' | 'regex';
  // the domain as validated: lowercased, no trailing dot, no "*." prefix
  name: string;
  // what goes into the domainlist.domain column
  pattern: string;
}

export const parseOwnDomain = (input: string): OwnDomain | null => {
  let d = input.toLowerCase();
  if (d.endsWith('.')) {
    d = d.slice(0, -1);
  }
  let kind: OwnDomain['kind'] = 'exact';
  if (d.startsWith('*.')) {
    kind = 'regex';
    d = d.slice(2);
  }
  if (!validDomain(d)) {
    return null;
  }
  return {
    kind,
    name: d,
    pattern: kind === 'regex' ? `(\\.|^)${d.replace(/\./g, '\\.')}$` : d,
  };
};

// The (kind, name) → display form the own-domain audit lines and
// show-domains share: regex-kind rows print as "*.name",
// exact rows as the bare name (own_show_name's inverse on parsed data).
export const ownDomainShown = (
  kind: OwnDomain['kind'],
  name: string,
): string => (kind === 'regex' ? `*.${name}` : name);

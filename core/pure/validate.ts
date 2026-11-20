// Name and value validation shared by commands/, the API and the clients.
// Every pattern cites the bash line it ports (ts-core migration → core/pure).
// Pure: no node: imports — safe for the browser clients and the API.

// cbe1e2b:dns/scripts/lib/resolve-user.inc:25 (valid_name) — profile and account-name style.
const NAME_RE = /^[a-z0-9]+$/;
// cbe1e2b:dns/scripts/lib/resolve-user.inc:7, ee5edbc:dns/scripts/users/add-profile.sh:16 — full user id argument (acct_name).
const USER_ID_RE = /^[a-z0-9_]+$/;
// 94dd585:dns/scripts/users/rate-limit.sh:14 — rate-limit target: user id, "@account" or "ip"-style bare word.
const RATE_LIMIT_TARGET_RE = /^@?[a-z0-9_]+$/;
// ab3a165:dns/scripts/users/add-account.sh:22 — account id: starts with a letter, 2–16 chars.
const ACCOUNT_ID_RE = /^[a-z][a-z0-9]{1,15}$/;
// ab3a165:dns/scripts/users/add-user.sh:13 — user name part (before the "_"): starts with a letter, max 16 chars.
const USER_NAME_RE = /^[a-z][a-z0-9]{0,15}$/;
// 94dd585:dns/scripts/users/rate-limit.sh:15, ab3a165:dns/scripts/users/add-user.sh:14 — qps limit.
const QPS_RE = /^[0-9]+$/;
// fccfb37:dns/scripts/lib/own-domains.inc:59 — domain labels; TLD 2–63 chars.
const DOMAIN_RE = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/;
// 72d036f:dns/scripts/users/who-ecs.sh:8 — one 10.x.y.z octet, leading zeros allowed.
const ECS_OCTET = '0*(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9]?[0-9])';
const ECS_RE = new RegExp(`^10\\.${ECS_OCTET}\\.${ECS_OCTET}\\.${ECS_OCTET}$`);

export const validName = (s: string): boolean => {
  return NAME_RE.test(s);
};

// fccfb37:dns/scripts/lib/own-domains.inc:59 and the why.sh:17 domain
// argument — same pattern as DOMAIN_RE above.
export const validDomain = (s: string): boolean => {
  return DOMAIN_RE.test(s);
};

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
  return QPS_RE.test(s);
};

// 94dd585:dns/scripts/users/rate-limit.sh:32,40,59 and
// ab3a165:dns/scripts/users/set-quota.sh:14,18-19 — bash `[ ]` integer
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

// 723c29b:dns/scripts/check/debug-user.sh:19-21 — "off" or a minute count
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

// fccfb37:dns/scripts/lib/own-domains.inc:53-61 (own_parse) — lowercases, strips one trailing dot,
// "*." prefix means the regex kind stored in gravity.db.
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
  if (!DOMAIN_RE.test(d)) {
    return null;
  }
  return {
    kind,
    name: d,
    pattern: kind === 'regex' ? `(\\.|^)${d.replace(/\./g, '\\.')}$` : d,
  };
};

// The (kind, name) → display form the own-domain audit lines and the
// own-domains-import report share: regex-kind rows print as "*.name",
// exact rows as the bare name (own_show_name's inverse on parsed data).
export const ownDomainShown = (
  kind: OwnDomain['kind'],
  name: string,
): string => (kind === 'regex' ? `*.${name}` : name);

// 72d036f:dns/scripts/users/who-ecs.sh:6-9 — strips a trailing "/32" (only that suffix), then requires 10.x.y.z.
// Returns the normalized address ("10.x.y.z"), or null when it is not an ECS address.
export const parseEcsAddress = (input: string): string | null => {
  const ip = input.endsWith('/32') ? input.slice(0, -3) : input;
  return ECS_RE.test(ip) ? ip : null;
};

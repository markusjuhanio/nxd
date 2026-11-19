// Data model types and ECS address numbering, ported from the lua file formats
// and ee5edbc:dns/scripts/users/add-profile.sh:37-49 (ts-core migration → core/pure).
// Pure: no node: imports — safe for the browser clients and the API.
// The lua files themselves are parsed by core/{accounts,users,dnsdist}/* (lands with the first
// command that needs it); these types describe what those parsers return.

// accounts table row (SQLite store since roadmap 2 b2-2; the accounts.lua
// writer shape was ab3a165:dns/scripts/users/add-account.sh:30).
export interface Account {
  contact: string;
  id: string;
  maxProfiles: number;
  maxUsers: number;
}

// users.lua row — ee5edbc:dns/scripts/users/add-profile.sh:61; "stats=false" is an optional trailing flag
// (09681ee:dns/scripts/users/set-stats.sh:15), absent means stats are on.
export interface Profile {
  acct: string;
  dl: string;
  ecs: string; // "10.X.Y.Z/32"
  path: string;
  profile: string; // default | ads | security | kids | none | ...
  sni: string;
  statsOff: boolean;
  user: string; // full user id, e.g. a3f9c1_liisa
}

// A user is every Profile row sharing one user id (resolve-user.inc subject).
export interface User {
  acct: string;
  id: string; // full user id
  name: string; // id without the "<acct>_" prefix (ab3a165:dns/scripts/users/add-user.sh:25)
  profiles: Profile[];
}

// limits.lua entry — 94dd585:dns/scripts/users/rate-limit.sh:19-21,44-48. key is the lua key:
// a user id, "_ip" (per-IP DoH limit) or "@<account>".
export interface Limit {
  key: string;
  qps: number;
}

// ECS numbering — ee5edbc:dns/scripts/users/add-profile.sh:37-49.
// Address is 10.X.Y.Z/32: user number n = (X-200)*254 + Y with X in 200..232
// and Y in 1..254 (up to 8382 users); Z is the profile octet 1..254.
export const ECS_USER_BASE = 200;
export const ECS_MAX_USERS = 33 * 254; // 8382 — ee5edbc:dns/scripts/users/add-profile.sh:43
export const ECS_MAX_PROFILES = 254; // ee5edbc:dns/scripts/users/add-profile.sh:38,48

export interface EcsParts {
  x: number;
  y: number;
  z: number;
}

// Lenient parse of the "10.X.Y.Z/32" stored in users.lua (the bash side extracts
// the same digits with grep -oP 'ecs="10\.\K[0-9]+\.[0-9]+' etc. and does not
// range-check them). Returns null when the shape does not match.
// ee5edbc:dns/scripts/users/add-profile.sh:37-44
export const ecsParts = (ecs: string): EcsParts | null => {
  const m = /^10\.(\d+)\.(\d+)\.(\d+)(?:\/\d+)?$/.exec(ecs);
  if (!m) {
    return null;
  }
  return { x: Number(m[1]), y: Number(m[2]), z: Number(m[3]) };
};

// ee5edbc:dns/scripts/users/add-profile.sh:41 — n = (X-200)*254 + Y.
export const ecsUserNumber = (x: number, y: number): number => {
  return (x - ECS_USER_BASE) * 254 + y;
};

// Inverse of ecsUserNumber; null outside 1..ECS_MAX_USERS.
export const ecsXYOfUserNumber = (
  n: number,
): { x: number; y: number } | null => {
  if (n < 1 || n > ECS_MAX_USERS) {
    return null;
  }
  return {
    x: ECS_USER_BASE + Math.floor((n - 1) / 254),
    y: 1 + ((n - 1) % 254),
  };
};

// ee5edbc:dns/scripts/users/add-profile.sh:40-44 — next free user number over the existing ecs values;
// null when the user space is exhausted ("out of users").
export const nextUserEcsXY = (
  existing: readonly string[],
): { x: number; y: number } | null => {
  let max = 0;
  for (const ecs of existing) {
    const p = ecsParts(ecs);
    if (p) {
      max = Math.max(max, ecsUserNumber(p.x, p.y));
    }
  }
  return ecsXYOfUserNumber(max + 1);
};

// ee5edbc:dns/scripts/users/add-profile.sh:46-48 — next free profile octet Z for one user's X.Y prefix;
// null when the user's 254 addresses are used up ("out of addresses").
export const nextProfileOctet = (
  existing: readonly string[],
  x: number,
  y: number,
): number | null => {
  let max = 0;
  for (const ecs of existing) {
    const p = ecsParts(ecs);
    if (p && p.x === x && p.y === y) {
      max = Math.max(max, p.z);
    }
  }
  const z = max + 1;
  return z <= ECS_MAX_PROFILES ? z : null;
};

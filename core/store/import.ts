// core/store/import.ts — strict parsers for the four Lua data files
// (users.lua, accounts.lua, limits.lua, debug.lua) into the row sets the
// SQLite store holds (roadmap item 2, decision
// docs/plans/decisions/2026-11-19-data-source.md). Every line must be a
// wrapper line ('return {' / '}'), a blank line, or a canonical
// row/entry — the exact shape the writers produce — else an error naming
// the line, so a hand-edited or unusual file surfaces in the data-import
// dry run instead of being silently rewritten. Missing files import as
// empty sets. Values are checked against a Lua-string-safe charset
// (no '"', '\', newline or CR): they are interpolated into the generated
// files with no escaping, so a bad value must stop the import.
import { NxdError } from '../runtime/errors.ts';

export interface AccountRow {
  contact: string;
  id: string;
  maxProfiles: string;
  maxUsers: string;
}

export interface DebugRow {
  epoch: string;
  user: string;
}

export interface LimitRow {
  key: string;
  value: string;
}

export interface ProfileRow {
  acct: string;
  dl: string;
  ecs: string;
  path: string;
  profile: string;
  sni: string;
  statsOff: boolean;
  user: string;
}

export interface StoreRows {
  accounts: AccountRow[];
  debug: DebugRow[];
  limits: LimitRow[];
  profiles: ProfileRow[];
}

const LUA_UNSAFE = /["\\\n\r]/;

export const hasUnsafeLuaChar = (v: string): boolean => {
  return LUA_UNSAFE.test(v);
};

const luaSafe = (v: string, file: string, line: number): string => {
  if (hasUnsafeLuaChar(v)) {
    throw new NxdError('invalid', `${file}: line ${line}: unsafe value`);
  }
  return v;
};

// The 'return {' … '}' wrapper every data file shares; the middle lines
// are checked by the per-file parser. A missing file (null) is an empty
// set; a present-but-empty or wrongly wrapped file is an error.
const middleLines = (text: string | null, file: string): string[] => {
  if (text === null) {
    return [];
  }
  const lines = text.split('\n');
  if (lines.at(-1) === '') {
    lines.pop();
  }
  if (lines[0] !== 'return {') {
    throw new NxdError('invalid', `${file}: line 1 is not 'return {'`);
  }
  if (lines.at(-1) !== '}') {
    throw new NxdError('invalid', `${file}: last line is not '}'`);
  }
  return lines.slice(1, -1);
};

// users.lua rows — the exact shape renderProfileRows writes
// (core/store/render.ts); the ', stats=false' variant comes from
// profiles.stats_off (setProfileStats, core/store/db.ts).
const PROFILE_ROW_RE =
  /^ {2}\{ user="([^"]*)", profile="([^"]*)", dl="([^"]*)", path="([^"]*)", sni="([^"]*)", ecs="([^"]*)", acct="([^"]*)"(, stats=false)? \},$/;

export const parseProfileRows = (text: string | null): ProfileRow[] => {
  const rows: ProfileRow[] = [];
  const seen = new Set<string>();
  const lines = middleLines(text, 'users.lua');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const n = i + 2;
    if (line.trim() === '') {
      continue;
    }
    const m = PROFILE_ROW_RE.exec(line);
    if (m === null) {
      throw new NxdError(
        'invalid',
        `users.lua: line ${n} is not a canonical row`,
      );
    }
    const key = `${m[1]}/${m[2]}`;
    if (seen.has(key)) {
      throw new NxdError(
        'invalid',
        `users.lua: line ${n}: duplicate user/profile`,
      );
    }
    seen.add(key);
    rows.push({
      acct: luaSafe(m[7], 'users.lua', n),
      dl: luaSafe(m[3], 'users.lua', n),
      ecs: luaSafe(m[6], 'users.lua', n),
      path: luaSafe(m[4], 'users.lua', n),
      profile: luaSafe(m[2], 'users.lua', n),
      sni: luaSafe(m[5], 'users.lua', n),
      statsOff: m[8] === ', stats=false',
      user: luaSafe(m[1], 'users.lua', n),
    });
  }
  return rows;
};

// accounts.lua rows — the retired file's writer shape (the file is gone
// since roadmap 2 b2-2; the parser stays for test fixtures). Unindented
// `{ id=…, contact=…, max_users=N, max_profiles=N },`; leading spaces
// are tolerated; field order and values are strict.
const ACCOUNT_ROW_RE =
  /^ *\{ id="([^"]*)", contact="([^"]*)", max_users=([0-9]+), max_profiles=([0-9]+) \},$/;

export const parseAccountRows = (text: string | null): AccountRow[] => {
  const rows: AccountRow[] = [];
  const seen = new Set<string>();
  const lines = middleLines(text, 'accounts.lua');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const n = i + 2;
    if (line.trim() === '') {
      continue;
    }
    const m = ACCOUNT_ROW_RE.exec(line);
    if (m === null) {
      throw new NxdError(
        'invalid',
        `accounts.lua: line ${n} is not a canonical row`,
      );
    }
    if (seen.has(m[1])) {
      throw new NxdError('invalid', `accounts.lua: line ${n}: duplicate id`);
    }
    seen.add(m[1]);
    rows.push({
      contact: luaSafe(m[2], 'accounts.lua', n),
      id: luaSafe(m[1], 'accounts.lua', n),
      maxProfiles: m[4],
      maxUsers: m[3],
    });
  }
  return rows;
};

// limits.lua entries — the two shapes renderLimitsLua writes
// (core/dnsdist/limits.ts): `  key = value,` for user ids and `_ip`,
// `  ["@account"] = value,` for account limits. Values stay verbatim
// text so leading zeros survive; order is the renderer's job (it sorts).
const LIMITS_PLAIN_RE = /^ {2}([a-z0-9_]+) = ([0-9]+),$/;
const LIMITS_BRACKET_RE = /^ {2}\["(@[a-z0-9]+)"\] = ([0-9]+),$/;

export const parseLimitRows = (text: string | null): LimitRow[] => {
  const rows: LimitRow[] = [];
  const seen = new Set<string>();
  const lines = middleLines(text, 'limits.lua');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const n = i + 2;
    if (line.trim() === '') {
      continue;
    }
    const bm = LIMITS_BRACKET_RE.exec(line);
    const m = bm ?? LIMITS_PLAIN_RE.exec(line);
    if (m === null) {
      throw new NxdError(
        'invalid',
        `limits.lua: line ${n} is not a canonical entry`,
      );
    }
    if (seen.has(m[1])) {
      throw new NxdError('invalid', `limits.lua: line ${n}: duplicate key`);
    }
    seen.add(m[1]);
    rows.push({ key: m[1], value: m[2] });
  }
  return rows;
};

// debug.lua entries — the shape renderDebugLua writes
// (core/dnsdist/debug.ts): `  ["user"] = epoch,`. Duplicate users are
// kept (the Lua table keeps the last one; the file order is preserved).
const DEBUG_ENTRY_RE = /^ {2}\["([a-z0-9_]+)"\] = ([0-9]+),$/;

export const parseDebugRows = (text: string | null): DebugRow[] => {
  const rows: DebugRow[] = [];
  const lines = middleLines(text, 'debug.lua');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const n = i + 2;
    if (line.trim() === '') {
      continue;
    }
    const m = DEBUG_ENTRY_RE.exec(line);
    if (m === null) {
      throw new NxdError(
        'invalid',
        `debug.lua: line ${n} is not a canonical entry`,
      );
    }
    rows.push({ epoch: m[2], user: m[1] });
  }
  return rows;
};

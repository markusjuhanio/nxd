// core/store/render.ts — row sets back into the exact Lua texts dnsdist
// reads (roadmap item 2 task a). Reuses renderLimitsLua/renderDebugLua;
// the users.lua row shape mirrors insertProfileRow's field order
// (core/users/users.ts). accounts.lua is gone — accounts live only in
// the store (roadmap 2 b2-2), so there is no accounts renderer.
// renderChecked adds the publish-path validation:
// strict re-parse of the rendered text + record compare against the
// store rows, so a renderer bug can never reach the files.
import type { DebugRow, LimitRow, ProfileRow, StoreRows } from './import.ts';

import { renderDebugLua } from '../dnsdist/debug.ts';
import { renderLimitsLua } from '../dnsdist/limits.ts';
import { NxdError } from '../runtime/errors.ts';
import {
  hasUnsafeLuaChar,
  parseDebugRows,
  parseLimitRows,
  parseProfileRows,
} from './import.ts';

export interface RenderedFiles {
  debugLua: string;
  limitsLua: string;
  usersLua: string;
}

const unsafe = (v: string): void => {
  if (hasUnsafeLuaChar(v)) {
    throw new NxdError('failed', 'store value is not Lua-safe');
  }
};

// users.lua — `  { user=…, profile=…, dl=…, path=…, sni=…, ecs=…,
// acct=…(, stats=false)? },` per row, file order preserved.
export const renderProfileRows = (rows: readonly ProfileRow[]): string => {
  const lines = ['return {'];
  for (const r of rows) {
    for (const v of [r.acct, r.dl, r.ecs, r.path, r.profile, r.sni, r.user]) {
      unsafe(v);
    }
    const stats = r.statsOff ? ', stats=false' : '';
    lines.push(
      `  { user="${r.user}", profile="${r.profile}", dl="${r.dl}", ` +
        `path="${r.path}", sni="${r.sni}", ecs="${r.ecs}", ` +
        `acct="${r.acct}"${stats} },`,
    );
  }
  lines.push('}');
  return `${lines.join('\n')}\n`;
};

// limits.lua — the map renderLimitsLua sorts and formats.
export const renderLimitRows = (rows: readonly LimitRow[]): string => {
  const map = new Map<string, string>();
  for (const r of rows) {
    unsafe(r.key);
    unsafe(r.value);
    map.set(r.key, r.value);
  }
  return renderLimitsLua(map);
};

// debug.lua — entries in file order, duplicates kept.
export const renderDebugRows = (rows: readonly DebugRow[]): string => {
  const entries: [string, string][] = [];
  for (const r of rows) {
    unsafe(r.user);
    unsafe(r.epoch);
    entries.push([r.user, r.epoch]);
  }
  return renderDebugLua(entries);
};

export const renderStoreFiles = (rows: StoreRows): RenderedFiles => {
  return {
    debugLua: renderDebugRows(rows.debug),
    limitsLua: renderLimitRows(rows.limits),
    usersLua: renderProfileRows(rows.profiles),
  };
};

// Canonical JSON of a row set for the record compare: object keys sorted
// so parser- and loader-produced rows compare equal regardless of
// literal key order; array order is preserved (it is data).
const canonRows = (rows: readonly unknown[]): string => {
  return JSON.stringify(
    rows.map((r) =>
      Object.fromEntries(
        Object.entries(r as Record<string, unknown>).sort(([a], [b]) =>
          a < b ? -1 : a > b ? 1 : 0,
        ),
      ),
    ),
  );
};

// Render + verify: every produced file is strict-parsed again and its
// records compared to the store rows. A mismatch throws before any file
// is touched (publish validates all three up front).
export const renderChecked = (rows: StoreRows): RenderedFiles => {
  const out = renderStoreFiles(rows);
  const checks: [
    string,
    readonly unknown[],
    (text: string | null) => readonly unknown[],
  ][] = [
    ['debug.lua', rows.debug, parseDebugRows],
    ['limits.lua', rows.limits, parseLimitRows],
    ['users.lua', rows.profiles, parseProfileRows],
  ];
  for (const [file, source, parse] of checks) {
    const text =
      file === 'debug.lua'
        ? out.debugLua
        : file === 'limits.lua'
          ? out.limitsLua
          : out.usersLua;
    if (canonRows(parse(text)) !== canonRows(source)) {
      throw new NxdError(
        'failed',
        `${file}: rendered output does not match the store`,
      );
    }
  }
  return out;
};

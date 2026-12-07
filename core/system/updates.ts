// core/system/updates.ts — daily Caddy version check: compares the
// installed version with the latest release and writes
// /var/lib/nxd-updates/status for check:
// TS=<epoch>  UPD=<what has a newer version>  ERR=<what could not be checked>
import { chmodSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { programPaths } from '../runtime/bin.ts';
import { extractValuesForKey } from '../runtime/config.ts';
import { run } from '../runtime/exec.ts';
import { atomicWrite, readIfExists } from '../runtime/fsx.ts';

const GITHUB_LATEST =
  'https://api.github.com/repos/caddyserver/caddy/releases/latest';

// minimal fetch surface — tests inject a fake; global fetch satisfies it
export interface UpdateFetch {
  (
    url: string,
    init?: { redirect?: 'manual'; signal?: AbortSignal },
  ): Promise<{ json(): Promise<unknown>; ok: boolean }>;
}

// the latest release tag — any failure (network, HTTP error,
// timeout, missing tag_name) yields '' → ERR.
const caddyLatest = async (fetchFn: UpdateFetch): Promise<string> => {
  try {
    const res = await fetchFn(GITHUB_LATEST, {
      // redirects are not followed: a redirect body carries no
      // tag_name → ERR
      redirect: 'manual',
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) {
      return '';
    }
    const json = (await res.json()) as { tag_name?: unknown };
    // the value lands verbatim in the status file check reads — accept
    // only a release-tag shape, not arbitrary response text
    return typeof json.tag_name === 'string' &&
      /^v?[0-9][0-9A-Za-z.+-]*$/.test(json.tag_name)
      ? json.tag_name
      : '';
  } catch {
    return '';
  }
};

// the first field of the `caddy version` output line;
// a spawn failure yields ''
const caddyCur = async (ctx: ServerContext): Promise<string> => {
  try {
    const r = await run([programPaths.caddy, 'version'], {
      allowFail: true,
      runner: ctx.dependencies.runner,
      stderr: 'ignore',
    });
    return r.stdout
      .split('\n')
      .map((l) => l.trim().split(/\s+/)[0])
      .join('\n')
      .replace(/\n+$/, '');
  } catch {
    return '';
  }
};

export const checkUpdates = async (ctx: ServerContext): Promise<void> => {
  const fetchFn = ctx.dependencies.updateFetch ?? fetch;
  const outDir = ctx.nxdUpdatesDir;
  mkdirSync(outDir, { recursive: true });
  chmodSync(outDir, 0o755);
  const upd: string[] = [];
  const errs: string[] = [];
  const nowMs = ctx.dependencies.nowMilliseconds ?? Date.now();

  const cur = await caddyCur(ctx);
  const latest = await caddyLatest(fetchFn);
  if (cur !== '' && latest !== '') {
    if (cur !== latest) {
      upd.push(`caddy ${cur}->${latest}`);
    }
  } else {
    errs.push('caddy');
  }

  // write to a temp file, chmod 644, rename into place
  atomicWrite(
    join(outDir, 'status'),
    `TS=${Math.floor(nowMs / 1000)}\nUPD=${upd.join(' ')}\nERR=${errs.join(' ')}\n`,
    0o644,
  );
};

// status snapshot reader

export interface UpdatesStatus {
  err: string;
  ts: number | null; // null = unparseable TS → the staleness test fails
  upd: string;
}

// an empty TS= counts as 0; a signed decimal epoch parses; anything
// else is null → the staleness test fails and the stored UPD shows.
const epochOrNull = (w: string): number | null => {
  const s = (w === '' ? '0' : w).trim();
  return /^[+-]?[0-9]+$/.test(s) ? Number(s) : null;
};

export const updatesStatus = (ctx: ServerContext): UpdatesStatus | null => {
  // an unreadable status file counts as no snapshot
  const text = readIfExists(join(ctx.nxdUpdatesDir, 'status'));
  if (text === null) {
    return null;
  }
  return {
    err: extractValuesForKey(text, 'ERR'),
    ts: epochOrNull(extractValuesForKey(text, 'TS')),
    upd: extractValuesForKey(text, 'UPD'),
  };
};

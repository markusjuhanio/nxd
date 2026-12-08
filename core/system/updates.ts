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

const GITHUB_LATEST_RELEASE_URL =
  'https://api.github.com/repos/caddyserver/caddy/releases/latest';

// minimal fetch surface — tests inject a fake; global fetch satisfies it
export interface UpdateCheckFetch {
  (
    url: string,
    init?: { redirect?: 'manual'; signal?: AbortSignal },
  ): Promise<{ json(): Promise<unknown>; ok: boolean }>;
}

// the latest release tag — any failure (network, HTTP error,
// timeout, missing tag_name) yields '' → ERR.
const fetchLatestCaddyVersion = async (
  fetcher: UpdateCheckFetch,
): Promise<string> => {
  try {
    const response = await fetcher(GITHUB_LATEST_RELEASE_URL, {
      // redirects are not followed: a redirect body carries no
      // tag_name → ERR
      redirect: 'manual',
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) {
      return '';
    }
    const json = (await response.json()) as { tag_name?: unknown };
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
const readInstalledCaddyVersion = async (
  context: ServerContext,
): Promise<string> => {
  try {
    const result = await run([programPaths.caddy, 'version'], {
      allowFail: true,
      runner: context.dependencies.runner,
      stderr: 'ignore',
    });
    return result.stdout
      .split('\n')
      .map((line) => line.trim().split(/\s+/)[0])
      .join('\n')
      .replace(/\n+$/, '');
  } catch {
    return '';
  }
};

export const refreshUpdateStatus = async (
  context: ServerContext,
): Promise<void> => {
  const fetcher = context.dependencies.updateFetch ?? fetch;
  const outDir = context.nxdUpdatesDir;
  mkdirSync(outDir, { recursive: true });
  chmodSync(outDir, 0o755);
  const updateNames: string[] = [];
  const errorNames: string[] = [];
  const nowMilliseconds = context.dependencies.nowMilliseconds ?? Date.now();

  const currentVersion = await readInstalledCaddyVersion(context);
  const latest = await fetchLatestCaddyVersion(fetcher);
  if (currentVersion !== '' && latest !== '') {
    if (currentVersion !== latest) {
      updateNames.push(`caddy ${currentVersion}->${latest}`);
    }
  } else {
    errorNames.push('caddy');
  }

  // write to a temp file, chmod 644, rename into place
  atomicWrite(
    join(outDir, 'status'),
    `TS=${Math.floor(nowMilliseconds / 1000)}\nUPD=${updateNames.join(' ')}\nERR=${errorNames.join(' ')}\n`,
    0o644,
  );
};

export interface UpdatesStatus {
  err: string;
  ts: number | null; // null = unparseable TS → the staleness test fails
  upd: string;
}

// an empty TS= counts as 0; a signed decimal epoch parses; anything
// else is null → the staleness test fails and the stored UPD shows.
const parseEpochSecondsOrNull = (rawValue: string): number | null => {
  const normalizedText = (rawValue === '' ? '0' : rawValue).trim();
  return /^[+-]?[0-9]+$/.test(normalizedText) ? Number(normalizedText) : null;
};

export const readUpdateCheckStatus = (
  context: ServerContext,
): UpdatesStatus | null => {
  // an unreadable status file counts as no snapshot
  const text = readIfExists(join(context.nxdUpdatesDir, 'status'));
  if (text === null) {
    return null;
  }
  return {
    err: extractValuesForKey(text, 'ERR'),
    ts: parseEpochSecondsOrNull(extractValuesForKey(text, 'TS')),
    upd: extractValuesForKey(text, 'UPD'),
  };
};

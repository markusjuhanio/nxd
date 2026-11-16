#!/usr/bin/env node
// update-check.ts — daily Caddy/Pi-hole version check (ports
// update-check.sh): compares installed versions with the latest releases
// and writes /var/lib/nxd-updates/status for check:
// TS=<epoch>  UPD=<what has a newer version>  ERR=<what could not be checked>
import { chmodSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import { bin } from '../../../core/runtime/bin.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { run } from '../../../core/runtime/exec.ts';
import { atomicWrite, readIfExists } from '../../../core/runtime/fsx.ts';

const GITHUB_LATEST =
  'https://api.github.com/repos/caddyserver/caddy/releases/latest';

// minimal fetch surface — tests inject a fake; global fetch satisfies it
export interface UpdateFetch {
  (
    url: string,
    init?: { redirect?: 'manual'; signal?: AbortSignal },
  ): Promise<{ json(): Promise<unknown>; ok: boolean }>;
}

// curl -fsS -m 20 … | grep -oP '"tag_name":\s*"\K[^"]+' — any failure
// (network, HTTP error, timeout, missing tag_name) yields '' → ERR.
const caddyLatest = async (fetchFn: UpdateFetch): Promise<string> => {
  try {
    const res = await fetchFn(GITHUB_LATEST, {
      // curl has no -L: a redirect body carries no tag_name → ERR,
      // redirect:'manual' reproduces that instead of following it
      redirect: 'manual',
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) {
      return '';
    }
    const json = (await res.json()) as { tag_name?: unknown };
    return typeof json.tag_name === 'string' ? json.tag_name : '';
  } catch {
    return '';
  }
};

// sed -n "s/^KEY=//p" file — every matching line's remainder, newline-joined
// like $( ) output (no trailing newline).
const sedValues = (text: string, key: string): string => {
  const re = new RegExp(`^${key}=(.*)$`, 'gm');
  return [...text.matchAll(re)]
    .map((m) => m[1])
    .join('\n')
    .replace(/\n+$/, '');
};

// update-check.sh:10 — caddy version | awk '{print $1}' per line;
// a spawn failure yields '' like the bash's 2>/dev/null
const caddyCur = async (ctx: ServerContext): Promise<string> => {
  try {
    const r = await run([bin.caddy, 'version'], {
      allowFail: true,
      runner: ctx.runner,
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

export const checkUpdates = async (
  ctx: ServerContext,
  io: Io,
  fetchFn: UpdateFetch = fetch,
): Promise<number> => {
  const outDir = ctx.nxdUpdatesDir;
  // update-check.sh:8-9
  mkdirSync(outDir, { recursive: true });
  chmodSync(outDir, 0o755);
  const upd: string[] = [];
  const errs: string[] = [];
  const nowMs = ctx.nowMs ?? Date.now();

  // update-check.sh:10-12
  const cur = await caddyCur(ctx);
  const latest = await caddyLatest(fetchFn);
  // update-check.sh:12
  if (cur !== '' && latest !== '') {
    if (cur !== latest) {
      upd.push(`caddy ${cur}->${latest}`);
    }
  } else {
    errs.push('caddy');
  }

  // update-check.sh:14-17 — Pi-hole's own updater keeps installed and
  // latest versions in /etc/pihole/versions
  const vtext = readIfExists(ctx.piholeVersions) ?? '';
  for (const p of ['CORE', 'WEB', 'FTL'] as const) {
    const c = sedValues(vtext, `${p}_VERSION`);
    const g = sedValues(vtext, `GITHUB_${p}_VERSION`);
    const name = `pihole-${p.toLowerCase()}`;
    if (c !== '' && g !== '') {
      if (c !== g) {
        upd.push(`${name} ${c}->${g}`);
      }
    } else {
      errs.push(name);
    }
  }

  // update-check.sh:19-21 — mktemp + chmod 644 + mv
  atomicWrite(
    join(outDir, 'status'),
    `TS=${Math.floor(nowMs / 1000)}\nUPD=${upd.join(' ')}\nERR=${errs.join(' ')}\n`,
    0o644,
  );
  return 0;
};

export const main = (ctx: ServerContext, _args: string[], io: Io) => {
  return checkUpdates(ctx, io);
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}

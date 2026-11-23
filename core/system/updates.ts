// core/system/updates.ts — daily Caddy version check (ports
// update-check.sh): compares the installed version with the latest
// release and writes /var/lib/nxd-updates/status for check:
// TS=<epoch>  UPD=<what has a newer version>  ERR=<what could not be checked>
import { chmodSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { bin } from '../runtime/bin.ts';
import { sedValues } from '../runtime/config.ts';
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

export const checkUpdates = async (ctx: ServerContext): Promise<void> => {
  const fetchFn = ctx.updateFetch ?? fetch;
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

  // update-check.sh:19-21 — mktemp + chmod 644 + mv
  atomicWrite(
    join(outDir, 'status'),
    `TS=${Math.floor(nowMs / 1000)}\nUPD=${upd.join(' ')}\nERR=${errs.join(' ')}\n`,
    0o644,
  );
};

// ---------- status snapshot reader (check-extra.inc:19-27) ----------

export interface UpdatesStatus {
  err: string;
  ts: number | null; // null = bash arithmetic error → the [ -gt ] test fails
  upd: string;
}

// check-extra.inc:22 — $(( NOW - ${UPTS:-0} )): an empty TS= is the ${…:-0}
// default; a signed decimal epoch parses; anything else fails the [ -gt ]
// test → the stored UPD shows. The bash arithmetic also accepted hex/octal/
// bare identifiers — that emulation is dropped (hand-corruption only, plan
// Limits).
const epochOrNull = (w: string): number | null => {
  const s = (w === '' ? '0' : w).trim();
  return /^[+-]?[0-9]+$/.test(s) ? Number(s) : null;
};

export const updatesStatus = (ctx: ServerContext): UpdatesStatus | null => {
  // check-extra.inc:20-22 — [ -r "$UPF" ] guard
  const text = readIfExists(join(ctx.nxdUpdatesDir, 'status'));
  if (text === null) {
    return null;
  }
  return {
    err: sedValues(text, 'ERR'),
    ts: epochOrNull(sedValues(text, 'TS')),
    upd: sedValues(text, 'UPD'),
  };
};

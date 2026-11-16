// core/checks/iptag.ts — port of ip-tag.sh:1-19 and the identical tag()
// inline in check-details.sh:22-38: a short name for an IP — "home", the
// PTR-derived operator label, or the last two host labels cut to 10.
// In-process cache replaces the per-IP `tag ip | getline` subprocesses
// (live.sh:16, live-sec.inc:3).
import type { ServerContext } from '../runtime/context.ts';

import { bin } from '../runtime/bin.ts';
import { parseEnvFile } from '../runtime/config.ts';
import { run } from '../runtime/exec.ts';
import { readIfExists } from '../runtime/fsx.ts';

// ip-tag.sh:8-18 — the suffix table in bash case order (first match wins).
const tagFromHost = (h: string): string => {
  if (h === '') {
    return '-';
  }
  if (h.endsWith('.inet.fi')) {
    return 'Telia';
  }
  if (h.endsWith('dnainternet.fi') || h.endsWith('.dna.fi')) {
    return 'DNA';
  }
  if (h.includes('elisa')) {
    return 'Elisa';
  }
  // ip-tag.sh:13 — *googleusercontent.com has no leading dot
  if (h.endsWith('googleusercontent.com') || h.endsWith('.google.com')) {
    return 'Google';
  }
  if (h.endsWith('amazonaws.com')) {
    return 'AWS';
  }
  if (h.includes('hetzner')) {
    return 'Hetzner';
  }
  if (h.includes('censys')) {
    return 'Censys';
  }
  if (h.includes('shodan')) {
    return 'Shodan';
  }
  // awk -F. '{ if (NF>=2) print $(NF-1)"."$NF; else print $0 }' | cut -c1-10
  const labels = h.split('.');
  const last2 =
    labels.length >= 2
      ? `${labels[labels.length - 2]}.${labels[labels.length - 1]}`
      : h;
  return last2.slice(0, 10);
};

export interface IpTagger {
  tag(ip: string): Promise<string>;
}

// The DOMAIN→homeip dig runs once (ip-tag.sh:4 reads config.env); each
// tag() is cached per IP like the awk `if (ip in C)` maps.
export const makeIpTagger = async (ctx: ServerContext): Promise<IpTagger> => {
  const env = parseEnvFile(readIfExists(ctx.configEnv) ?? '');
  const domain = env.DOMAIN ?? '';
  let homeIp = '';
  if (domain !== '') {
    try {
      const r = await run(
        [
          bin.dig,
          '+short',
          domain,
          '@127.0.0.1',
          '-p',
          '5335',
          '+time=1',
          '+tries=1',
        ],
        { allowFail: true, runner: ctx.runner, stderr: 'ignore' },
      );
      // ip-tag.sh:4 — head -n1 takes the literal first line, empty included
      homeIp = r.stdout.split('\n')[0] ?? '';
    } catch {
      homeIp = '';
    }
  }
  const cache = new Map<string, string>();
  const tag = async (ip: string): Promise<string> => {
    if (homeIp !== '' && ip === homeIp) {
      return 'home';
    }
    const hit = cache.get(ip);
    if (hit !== undefined) {
      return hit;
    }
    let host: string;
    try {
      const r = await run(
        [bin.dig, '-x', ip, '+short', '+time=1', '+tries=1'],
        {
          allowFail: true,
          runner: ctx.runner,
          stderr: 'ignore', // ip-tag.sh:7 2>/dev/null
          timeoutMs: 2000, // timeout 2
        },
      );
      // ip-tag.sh:7 — grep -v '^;' then head -n1: the first non-; line,
      // empty lines count (no skip-empty)
      host = (r.stdout.split('\n').find((l) => !l.startsWith(';')) ?? '')
        .replace(/\.$/, '')
        .toLowerCase();
    } catch {
      host = '';
    }
    const out = tagFromHost(host);
    cache.set(ip, out);
    return out;
  };
  return { tag };
};

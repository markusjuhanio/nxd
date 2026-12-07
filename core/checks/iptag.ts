// core/checks/iptag.ts — a short name for an IP: "home", the
// PTR-derived operator label, or the last two host labels cut to 10.
// Results are cached per IP in-process.
import type { ServerContext } from '../runtime/context.ts';

import { programPaths } from '../runtime/bin.ts';
import { parseEnvironmentFile } from '../runtime/config.ts';
import { run } from '../runtime/exec.ts';
import { readIfExists } from '../runtime/fsx.ts';

// the suffix table — first match wins.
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
  // *googleusercontent.com has no leading dot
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

// The DOMAIN→homeip dig runs once (reads config.env); each tag() is
// cached per IP.
export const makeIpTagger = async (ctx: ServerContext): Promise<IpTagger> => {
  const env = parseEnvironmentFile(readIfExists(ctx.configEnv) ?? '');
  const domain = env.DOMAIN ?? '';

  let homeIp = '';
  if (domain !== '') {
    try {
      const r = await run(
        [
          programPaths.dig,
          '+short',
          domain,
          '@127.0.0.1',
          '-p',
          '5335',
          '+time=1',
          '+tries=1',
        ],
        { allowFail: true, runner: ctx.dependencies.runner, stderr: 'ignore' },
      );
      // the literal first line, empty included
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
        [programPaths.dig, '-x', ip, '+short', '+time=1', '+tries=1'],
        {
          allowFail: true,
          runner: ctx.dependencies.runner,
          stderr: 'ignore',
          timeoutMs: 2000,
        },
      );
      // the first non-; line; empty lines count (no skip-empty)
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

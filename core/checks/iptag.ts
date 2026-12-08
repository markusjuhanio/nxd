// core/checks/iptag.ts — a short name for an IP: "home", the
// PTR-derived operator label, or the last two host labels cut to 10
// when no operator matches. Results are cached per IP in-process.
import type { ServerContext } from '../runtime/context.ts';

import { programPaths } from '../runtime/bin.ts';
import { parseEnvironmentFile } from '../runtime/config.ts';
import { run } from '../runtime/exec.ts';
import { readIfExists } from '../runtime/fsx.ts';

// the suffix table — first match wins.
const deriveTagFromHost = (host: string): string => {
  if (host === '') {
    return '-';
  }
  if (host.endsWith('.inet.fi')) {
    return 'Telia';
  }
  if (host.endsWith('dnainternet.fi') || host.endsWith('.dna.fi')) {
    return 'DNA';
  }
  if (host.includes('elisa')) {
    return 'Elisa';
  }
  // *googleusercontent.com has no leading dot
  if (host.endsWith('googleusercontent.com') || host.endsWith('.google.com')) {
    return 'Google';
  }
  if (host.endsWith('amazonaws.com')) {
    return 'AWS';
  }
  if (host.includes('hetzner')) {
    return 'Hetzner';
  }
  if (host.includes('censys')) {
    return 'Censys';
  }
  if (host.includes('shodan')) {
    return 'Shodan';
  }
  const labels = host.split('.');
  const lastTwoLabels =
    labels.length >= 2
      ? `${labels[labels.length - 2]}.${labels[labels.length - 1]}`
      : host;
  return lastTwoLabels.slice(0, 10);
};

export interface IpTagger {
  tagIp(ip: string): Promise<string>;
}

// The DOMAIN→homeip dig runs once (reads config.env); each tagIp() is
// cached per IP.
export const createIpTagger = async (
  context: ServerContext,
): Promise<IpTagger> => {
  const env = parseEnvironmentFile(readIfExists(context.configEnv) ?? '');
  const domain = env.DOMAIN ?? '';

  let homeIp = '';
  if (domain !== '') {
    try {
      const result = await run(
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
        {
          allowFail: true,
          runner: context.dependencies.runner,
          stderr: 'ignore',
        },
      );
      // the literal first line, empty included
      homeIp = result.stdout.split('\n')[0] ?? '';
    } catch {
      homeIp = '';
    }
  }

  const cache = new Map<string, string>();
  const tagIp = async (ip: string): Promise<string> => {
    if (homeIp !== '' && ip === homeIp) {
      return 'home';
    }
    const cachedTag = cache.get(ip);
    if (cachedTag !== undefined) {
      return cachedTag;
    }

    let host: string;
    try {
      const result = await run(
        [programPaths.dig, '-x', ip, '+short', '+time=1', '+tries=1'],
        {
          allowFail: true,
          runner: context.dependencies.runner,
          stderr: 'ignore',
          timeoutMs: 2000,
        },
      );
      // the first non-; line; empty lines count (no skip-empty)
      host = (
        result.stdout.split('\n').find((line) => !line.startsWith(';')) ?? ''
      )
        .replace(/\.$/, '')
        .toLowerCase();
    } catch {
      host = '';
    }

    const tag = deriveTagFromHost(host);
    cache.set(ip, tag);
    return tag;
  };
  return { tagIp };
};

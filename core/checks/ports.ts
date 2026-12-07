// core/checks/ports.ts — the UFW/kernel-journal line filters shared
// by the checks: dropped connections (check-ports), the
// accepted/blocked DoT counts and dnsdist's outbound blocks
// (check-all, check-details). The journal is one kernelJournal fetch
// filtered in place — a journalctl failure propagates to the caller
// instead of reading as empty output.
import type { ServerContext } from '../runtime/context.ts';

import { checkSince, kernelJournal } from './since.ts';

// 'UFW BLOCK' lines minus the private-source/SPT/DPT/ICMP exclusions.
// The exclusion patterns keep their trailing space
// ('SPT=(80|443|853) '); the SRC= exclusion's dots match literally — a
// dead corner either way for real IP fields.
export const droppedLines = (lines: string[]): string[] => {
  return lines.filter(
    (l) =>
      l.includes('UFW BLOCK') &&
      !/SRC=(?:127\.|192\.168\.|10\.|fe80:|0000:0000:0000:0000:0000:0000:0000:0000)/.test(
        l,
      ) &&
      !/SPT=(?:80|443|853) /.test(l) &&
      !/DPT=(?:80|443|853|51820) /.test(l) &&
      !l.includes('PROTO=ICMP'),
  );
};

// the accepted DoT connections in the window. `DPT=853` has NO
// trailing space — the substring match also catches DPT=8530.
export const dotAcceptedLines = (lines: string[]): string[] => {
  return lines.filter(
    (l) =>
      l.includes('UFW ALLOW') &&
      l.includes('DPT=853') &&
      !l.includes('SRC=127.0.0.1 '),
  );
};

// the SRC= values of the accepted DoT lines.
export const dotSrcIps = (lines: string[]): string[] => {
  return [...lines.join('\n').matchAll(/SRC=(\S+)/g)].map((m) => m[1]);
};

// blocked outbound attempts to port 853.
export const dotBlockedLines = (lines: string[]): string[] => {
  return lines.filter((l) => l.includes('UFW BLOCK') && l.includes('DPT=853'));
};

// the dropped-connections list for the reporting window. Throws
// ExecError when the journal cannot be read — the command maps that to
// the child's exit code (nonzero only means "log unreadable").
export const droppedPorts = async (ctx: ServerContext): Promise<string[]> => {
  const nowSec = Math.floor(
    (ctx.dependencies.nowMilliseconds ?? Date.now()) / 1000,
  );
  return droppedLines(await kernelJournal(ctx, checkSince(ctx, nowSec)));
};

// core/checks/ports.ts — kernel-journal line filters shared by the
// checks: dropped connections, accepted/blocked DoT counts and
// dnsdist's outbound blocks. Each reader fetches the journal once and
// filters it in place; a journalctl failure propagates to the caller
// instead of reading as empty output.
import type { ServerContext } from '../runtime/context.ts';

import { readCheckWindowStart, readKernelJournalLines } from './since.ts';

// 'UFW BLOCK' lines minus the private-source/SPT/DPT/ICMP exclusions.
// The exclusion patterns keep their trailing space
// ('SPT=(80|443|853) '); the SRC= exclusion's dots match literally — a
// dead corner either way for real IP fields.
export const filterDroppedFirewallLines = (lines: string[]): string[] => {
  return lines.filter(
    (line) =>
      line.includes('UFW BLOCK') &&
      !/SRC=(?:127\.|192\.168\.|10\.|fe80:|0000:0000:0000:0000:0000:0000:0000:0000)/.test(
        line,
      ) &&
      !/SPT=(?:80|443|853) /.test(line) &&
      !/DPT=(?:80|443|853|51820) /.test(line) &&
      !line.includes('PROTO=ICMP'),
  );
};

// the accepted DoT connections in the window. `DPT=853` has no
// trailing space — the substring match also catches DPT=8530.
export const filterAcceptedDotLines = (lines: string[]): string[] => {
  return lines.filter(
    (line) =>
      line.includes('UFW ALLOW') &&
      line.includes('DPT=853') &&
      !line.includes('SRC=127.0.0.1 '),
  );
};

// the SRC= values of the accepted DoT lines.
export const extractDotSourceIps = (lines: string[]): string[] => {
  return [...lines.join('\n').matchAll(/SRC=(\S+)/g)].map((match) => match[1]);
};

// blocked outbound attempts to port 853.
export const filterBlockedDotLines = (lines: string[]): string[] => {
  return lines.filter(
    (line) => line.includes('UFW BLOCK') && line.includes('DPT=853'),
  );
};

// the dropped-connections list for the reporting window. Throws
// ExecError when the journal cannot be read — the command maps that to
// the child's exit code (nonzero only means "log unreadable").
export const listDroppedFirewallLines = async (
  context: ServerContext,
): Promise<string[]> => {
  const nowSeconds = Math.floor(
    (context.dependencies.nowMilliseconds ?? Date.now()) / 1000,
  );
  return filterDroppedFirewallLines(
    await readKernelJournalLines(
      context,
      readCheckWindowStart(context, nowSeconds),
    ),
  );
};

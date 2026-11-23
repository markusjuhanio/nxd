// core/checks/ports.ts — the UFW/kernel-journal line filters shared by the
// checks: dropped connections (check-ports.sh:3-7), the accepted/blocked
// DoT counts and dnsdist's outbound blocks (check-all.sh:34-41,
// check-details.sh:58-63). The journalctl + grep pipelines are now one
// kernelJournal fetch filtered in place — a journalctl failure propagates
// to the caller instead of hiding behind a mid-pipe grep's exit code like
// it did in bash (hidden error #2).
import type { ServerContext } from '../runtime/context.ts';

import { checkSince, kernelJournal } from './since.ts';

// check-ports.sh:5-6 — the grep chain verbatim: 'UFW BLOCK' minus the
// private-source/SPT/DPT/ICMP exclusions. The -vE patterns become regexes;
// their trailing space is kept ('SPT=(80|443|853) '); the SRC= exclusion's
// `.` was any-char in the grep pattern, literal here — a dead corner for
// real IP fields.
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

// check-all.sh:36-37 / check-details.sh:60-61 — accepted DoT connections in
// the window. `DPT=853` has NO trailing space: the grep substring also
// matched DPT=8530 — the quirk is kept.
export const dotAcceptedLines = (lines: string[]): string[] => {
  return lines.filter(
    (l) =>
      l.includes('UFW ALLOW') &&
      l.includes('DPT=853') &&
      !l.includes('SRC=127.0.0.1 '),
  );
};

// check-all.sh:41 / check-details.sh:61 — the SRC= values of the
// accepted DoT lines (grep -oP 'SRC=\K\S+' over the window).
export const dotSrcIps = (lines: string[]): string[] => {
  return [...lines.join('\n').matchAll(/SRC=(\S+)/g)].map((m) => m[1]);
};

// check-details.sh:62-63 — blocked outbound attempts to port 853.
export const dotBlockedLines = (lines: string[]): string[] => {
  return lines.filter((l) => l.includes('UFW BLOCK') && l.includes('DPT=853'));
};

// check-ports.sh:3-7 — the dropped-connections list for the reporting
// window. Throws ExecError when the journal cannot be read — the command
// maps that to the child's exit code (nonzero only means "log unreadable").
export const droppedPorts = async (ctx: ServerContext): Promise<string[]> => {
  const nowSec = Math.floor((ctx.nowMs ?? Date.now()) / 1000);
  return droppedLines(await kernelJournal(ctx, checkSince(ctx, nowSec)));
};

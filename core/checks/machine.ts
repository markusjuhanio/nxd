// core/checks/machine.ts — the /proc + tool collectors/parsers shared
// by check-all and check-details. Raw readers and spawns here, pure
// parsers exported for tests; the output strings are shaped by the
// entries.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import {
  formatFixedDecimals,
  parseLeadingNumber,
  sortByNumberDescending,
} from '../pure/format.ts';
import { programPaths } from '../runtime/bin.ts';
import { run } from '../runtime/exec.ts';
import { readIfExists } from '../runtime/fsx.ts';

// ---------- self pids ----------

// Own pid plus the ancestor chain walked via /proc/*/status PPid: the
// monitor's own processes must stay out of the process lists, and
// under Node their comm is `node`, so a name match cannot catch them —
// the pid exclusion does. Off-Linux (no /proc) the chain degrades to
// the process itself.
export const ownPidChain = (): Set<number> => {
  const pids = new Set<number>();
  const pid = process.pid;
  pids.add(pid);
  if (process.ppid > 0) {
    pids.add(process.ppid);
  }

  let cur = pid;
  for (let depth = 0; depth < 16; depth++) {
    const text = readIfExists(`/proc/${cur}/status`);
    const m = text === null ? null : /^PPid:\s*(\d+)/m.exec(text);
    if (m === null) {
      break;
    }
    cur = Number(m[1]);
    pids.add(cur);
  }
  return pids;
};

// ---------- /proc files ----------

// meminfo covers the whole memory picture: used/total in MB from
// MemTotal/MemFree/Buffers/Cached/SReclaimable (missing fields count
// as 0), plus available = MemAvailable and swap used =
// SwapTotal-SwapFree, kB truncated to MB. Missing MemAvailable or
// SwapTotal reads as null, so the consumers' warn tests can stay false
// on absent data instead of comparing a coerced 0.
export const parseMeminfo = (
  text: string,
): {
  memAvailMb: number | null;
  swapUsedMb: number | null;
  totalMb: number;
  usedMb: number;
} => {
  const v: Partial<Record<string, number>> = {};
  for (const line of text.split('\n')) {
    const m = /^(\w+):\s*(\d+)/.exec(line);
    if (m !== null) {
      v[m[1]] = Number(m[2]); // kB
    }
  }

  const t = v['MemTotal'] ?? 0;
  const used =
    t -
    (v['MemFree'] ?? 0) -
    (v['Buffers'] ?? 0) -
    (v['Cached'] ?? 0) -
    (v['SReclaimable'] ?? 0);

  return {
    memAvailMb:
      v['MemAvailable'] === undefined
        ? null
        : Math.trunc(v['MemAvailable'] / 1024),
    swapUsedMb:
      v['SwapTotal'] === undefined
        ? null
        : Math.trunc((v['SwapTotal'] - (v['SwapFree'] ?? 0)) / 1024),
    totalMb: Math.trunc(t / 1024),
    usedMb: Math.trunc(used / 1024),
  };
};

export const memInfo = (
  path = '/proc/meminfo',
): ReturnType<typeof parseMeminfo> => {
  return parseMeminfo(readIfExists(path) ?? '');
};

// the three /proc/loadavg string fields verbatim (compares use the
// int part)
export const loadAvg = (
  path = '/proc/loadavg',
): { l1: string; l15: string; l5: string } => {
  const f = (readIfExists(path) ?? '').trim().split(/\s+/);
  return { l1: f[0] ?? '', l15: f[2] ?? '', l5: f[1] ?? '' };
};

// the avg300= value of the 'some' line ("0.00"), or null when the
// file is unreadable or missing the field (the consumers fall back to
// '0' or empty)
export const psiAvg300 = (path: string): string | null => {
  const text = readIfExists(path);
  if (text === null) {
    return null;
  }
  for (const line of text.split('\n')) {
    if (!/^some\b/.test(line)) {
      continue;
    }
    const m = /avg300=([0-9.]+)/.exec(line);
    return m?.[1] ?? null;
  }
  return null;
};

// uptime text: "%dd %dh" | "%dh %dmin" | "%dmin".
export const uptimeText = (path = '/proc/uptime'): string => {
  const sec = parseLeadingNumber(
    (readIfExists(path) ?? '').split(/\s+/)[0] ?? '',
  );
  const d = Math.trunc(sec / 86400);
  const h = Math.trunc((sec % 86400) / 3600);
  const m = Math.trunc((sec % 3600) / 60);
  if (d > 0) {
    return `${d}d ${h}h`;
  }
  if (h > 0) {
    return `${h}h ${m}min`;
  }
  return `${m}min`;
};

export const uptimeSeconds = (path = '/proc/uptime'): number => {
  return Math.trunc(
    parseLeadingNumber((readIfExists(path) ?? '').split(/\s+/)[0] ?? ''),
  );
};

// the deepest idle state's share of uptime: the numerically last
// stateN, its `time` (µs) / (uptime * 1e6) * 100, whole percent
export const cpuIdlePct = (
  uptimeSec: number,
  dir = '/sys/devices/system/cpu/cpu0/cpuidle',
): string => {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return 'n/a';
  }

  // the stateN directories sort numerically on N — the digit suffix
  // is all that varies
  const states = names
    .filter((n) => /^state\d+$/.test(n))
    .sort((a, b) => Number(a.slice(5)) - Number(b.slice(5)));

  const last = states.at(-1);
  if (last === undefined) {
    return 'n/a';
  }

  const t = parseLeadingNumber(readIfExists(join(dir, last, 'time')) ?? '');
  if (uptimeSec <= 0) {
    return '0%';
  }

  return `${formatFixedDecimals((t / (uptimeSec * 1000000)) * 100, 0)}%`;
};

// the throttle count, 'n/a' when unreadable or empty.
export const throttleCount = (
  path = '/sys/devices/system/cpu/cpu0/thermal_throttle/core_throttle_count',
): string => {
  return (readIfExists(path) ?? 'n/a').replace(/\n+$/, '') || 'n/a';
};

// ---------- smartctl ----------

// smartctl -H -A attribute table: name → raw 10th-field string, kept
// verbatim — no numeric coercion here, empty does not default either.
// The overall-health 'PASSED' lines are counted separately.
export const parseSmartctl = (
  text: string,
): { attrs: Map<string, string>; passed: number } => {
  const attrs = new Map<string, string>();
  let passed = 0;
  for (const line of text.split('\n')) {
    if (line.includes('PASSED')) {
      passed++;
    }
    const f = line.trim().split(/\s+/);
    // attribute rows: ID# NAME flag value worst thresh type updated when raw
    if (f.length >= 10 && /^\d+$/.test(f[0])) {
      if (!attrs.has(f[1])) {
        attrs.set(f[1], f[9]);
      }
    }
  }
  return { attrs, passed };
};

export const smartctlText = async (ctx: ServerContext): Promise<string> => {
  try {
    return (
      await run([programPaths.smartctl, '-H', '-A', '/dev/sda'], {
        allowFail: true,
        runner: ctx.dependencies.runner,
        stderr: 'ignore',
      })
    ).stdout;
  } catch {
    return '';
  }
};

// ---------- sensors / df / free / top / ps / du ----------

// the first 'Core 0: +N' match.
export const parseSensorsCore0 = (text: string): number | null => {
  const m = /Core 0:\s+\+([0-9]+)/.exec(text);
  return m === null ? null : Number(m[1]);
};

export const sensorsText = async (ctx: ServerContext): Promise<string> => {
  try {
    return (
      await run([programPaths.sensors], {
        allowFail: true,
        runner: ctx.dependencies.runner,
        stderr: 'ignore',
      })
    ).stdout;
  } catch {
    return '';
  }
};

// the single number of a --output= column (avail, pcent) — the digits
// of the last line. No digits → NaN: numeric compares against NaN are
// false, so a missing value never trips a threshold.
export const dfTailNumber = (text: string): number => {
  const last = text.replace(/\n+$/, '').split('\n').at(-1) ?? '';
  const digits = last.replace(/[^0-9]/g, '');
  return digits === '' ? NaN : Number(digits);
};

// the two numbers of the second line (used, size), truncated to
// integers
export const dfUsedSize = (text: string): { size: number; used: number } => {
  const line = text.split('\n')[1] ?? '';
  const f = line
    .trim()
    .split(/\s+/)
    .map((s) => Math.trunc(parseLeadingNumber(s)));
  return { size: f[1] ?? 0, used: f[0] ?? 0 };
};

export const dfText = async (
  ctx: ServerContext,
  args: string[],
): Promise<string> => {
  try {
    return (
      await run([programPaths.df, ...args], {
        allowFail: true,
        runner: ctx.dependencies.runner,
      })
    ).stdout;
  } catch {
    return '';
  }
};

// top -bn2 with a one-second delay, SECOND snapshot: first process row
// whose comm misses the kernel/command exclusion prefix; the monitor's
// own pids are excluded too (see ownPidChain). Output: "comm cpu%" —
// or null (TOP shows n/a).
const TOP_EXCLUDE =
  /^(kworker|ksoftirqd|kswapd|rcu|migration|jbd2|kcompactd|khugepaged|watchdog|irq|top|sudo|bash)/;

export const topProcess = (
  text: string,
  selfPids: ReadonlySet<number>,
): string | null => {
  let snap = 0;
  for (const line of text.split('\n')) {
    if (/^ *PID/.test(line)) {
      snap++;
      continue;
    }
    if (snap !== 2) {
      continue;
    }

    const f = line.trim().split(/\s+/);
    const pid = Number(f[0]);
    if (!/^[0-9]+$/.test(f[0] ?? '')) {
      continue;
    }

    const cmd = f[11] ?? '';
    if (TOP_EXCLUDE.test(cmd) || selfPids.has(pid)) {
      continue;
    }

    return `${cmd} ${f[8] ?? ''}%`;
  }
  return null;
};

export const topText = async (ctx: ServerContext): Promise<string> => {
  try {
    return (
      await run([programPaths.top, '-bn2', '-d1'], {
        allowFail: true,
        runner: ctx.dependencies.runner,
      })
    ).stdout;
  } catch {
    return '';
  }
};

// ps rows: the pid column feeds the self-exclusion, comm misses the
// exclusion list, rss summed per comm, sorted descending, top 2
// rendered "comm MB". args is read too: the .ts entries all run with
// comm 'node', so the script basename is recovered for the comm
// column.
const PS_EXCLUDE = /^(check-|ps$|awk$|sort$|sudo$|bash$)/;

const psComm = (comm: string, args: string): string => {
  if (comm !== 'node') {
    return comm;
  }
  const m = /(?:^|\s)(\S+\.ts)(?=\s|$)/.exec(args);
  return m === null ? comm : (m[1].split('/').pop() ?? comm);
};

export const psTop = (
  text: string,
  selfPids: ReadonlySet<number>,
): string[] => {
  const sums = new Map<string, number>();
  const lines = text.split('\n');
  for (let i = 1; i < lines.length; i++) {
    const f = lines[i].trim().split(/\s+/);
    if (f.length < 4) {
      continue;
    }
    const [pidS, comm0, rssS] = f;
    const comm = psComm(comm0, f.slice(3).join(' '));
    if (PS_EXCLUDE.test(comm) || selfPids.has(Number(pidS))) {
      continue;
    }
    sums.set(comm, (sums.get(comm) ?? 0) + parseLeadingNumber(rssS));
  }

  const rows = [...sums.entries()].map(([comm, sum]) => ({
    comm,
    line: `${sum} ${comm}`,
    num: sum,
  }));
  sortByNumberDescending(rows);

  return rows.slice(0, 2).map((r) => `${r.comm} ${Math.trunc(r.num / 1024)}M`);
};

export const psText = async (ctx: ServerContext): Promise<string> => {
  try {
    return (
      await run([programPaths.ps, '-eo', 'pid,comm,rss,args'], {
        allowFail: true,
        runner: ctx.dependencies.runner,
      })
    ).stdout;
  } catch {
    return '';
  }
};

// du -xsm output ("size\tpath") sorted descending, top 2 rendered by
// the entry ("path NNNM" / "path N.NG")
export const parseDu = (text: string): { path: string; size: number }[] => {
  const rows: { line: string; num: number; path: string }[] = [];
  for (const line of text.split('\n')) {
    if (line === '') {
      continue;
    }
    const f = line.trim().split(/\s+/);
    rows.push({
      line,
      num: parseLeadingNumber(f[0] ?? ''),
      path: f.slice(1).join(' '),
    });
  }

  sortByNumberDescending(rows);
  return rows.slice(0, 2).map((r) => ({ path: r.path, size: r.num }));
};

export const duText = async (ctx: ServerContext): Promise<string> => {
  try {
    return (
      await run(
        [programPaths.du, '-xsm', '/var/log', '/var/lib', '/opt', '/home'],
        {
          allowFail: true,
          runner: ctx.dependencies.runner,
          stderr: 'ignore',
        },
      )
    ).stdout;
  } catch {
    return '';
  }
};

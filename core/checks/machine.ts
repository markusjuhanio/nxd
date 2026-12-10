// core/checks/machine.ts — /proc readers and tool-output parsers
// shared by check-all and check-details. readers spawn or read
// files; parsers stay pure for tests.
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

// self pids

// the monitor's own pid plus its ancestor chain via /proc/*/status
// PPid. the monitor's own processes must stay out of the process
// lists and under Node their comm is `node`, so a name match cannot
// catch them — the pid exclusion does. without /proc the chain
// degrades to the process itself.
export const collectOwnProcessIds = (): Set<number> => {
  const pids = new Set<number>();
  const pid = process.pid;
  pids.add(pid);
  if (process.ppid > 0) {
    pids.add(process.ppid);
  }

  let currentPid = pid;
  for (let depth = 0; depth < 16; depth++) {
    const text = readIfExists(`/proc/${currentPid}/status`);
    const match = text === null ? null : /^PPid:\s*(\d+)/m.exec(text);
    if (match === null) {
      break;
    }
    currentPid = Number(match[1]);
    pids.add(currentPid);
  }
  return pids;
};

// /proc files

// used/total in MB from MemTotal/MemFree/Buffers/Cached/SReclaimable
// (missing fields count as 0), available = MemAvailable, swap used =
// SwapTotal-SwapFree, kB truncated to MB. a missing MemAvailable or
// SwapTotal reads as null so a warn never compares a coerced 0.
export const parseMemoryInfo = (
  text: string,
): {
  memoryAvailableMegabytes: number | null;
  swapUsedMegabytes: number | null;
  totalMegabytes: number;
  usedMegabytes: number;
} => {
  const memoryValues: Partial<Record<string, number>> = {};
  for (const line of text.split('\n')) {
    const match = /^(\w+):\s*(\d+)/.exec(line);
    if (match !== null) {
      memoryValues[match[1]] = Number(match[2]); // kB
    }
  }

  const totalKilobytes = memoryValues['MemTotal'] ?? 0;
  const used =
    totalKilobytes -
    (memoryValues['MemFree'] ?? 0) -
    (memoryValues['Buffers'] ?? 0) -
    (memoryValues['Cached'] ?? 0) -
    (memoryValues['SReclaimable'] ?? 0);

  return {
    memoryAvailableMegabytes:
      memoryValues['MemAvailable'] === undefined
        ? null
        : Math.trunc(memoryValues['MemAvailable'] / 1024),
    swapUsedMegabytes:
      memoryValues['SwapTotal'] === undefined
        ? null
        : Math.trunc(
            (memoryValues['SwapTotal'] - (memoryValues['SwapFree'] ?? 0)) /
              1024,
          ),
    totalMegabytes: Math.trunc(totalKilobytes / 1024),
    usedMegabytes: Math.trunc(used / 1024),
  };
};

export const readMemoryInfo = (
  path = '/proc/meminfo',
): ReturnType<typeof parseMemoryInfo> => {
  return parseMemoryInfo(readIfExists(path) ?? '');
};

// the three /proc/loadavg fields verbatim (compares use the int part)
export const readLoadAverages = (
  path = '/proc/loadavg',
): { fifteenMinutes: string; fiveMinutes: string; oneMinute: string } => {
  const fields = (readIfExists(path) ?? '').trim().split(/\s+/);
  return {
    fifteenMinutes: fields[2] ?? '',
    fiveMinutes: fields[1] ?? '',
    oneMinute: fields[0] ?? '',
  };
};

// the avg300= value of the 'some' line ("0.00"), or null when the
// file is unreadable or missing the field (the consumers fall back to
// '0' or empty)
export const readPressureStallAverage300 = (path: string): string | null => {
  const text = readIfExists(path);
  if (text === null) {
    return null;
  }
  for (const line of text.split('\n')) {
    if (!/^some\b/.test(line)) {
      continue;
    }
    const match = /avg300=([0-9.]+)/.exec(line);
    return match?.[1] ?? null;
  }
  return null;
};

// uptime text: "%dd %dh" | "%dh %dmin" | "%dmin".
export const readUptimeText = (path = '/proc/uptime'): string => {
  const seconds = parseLeadingNumber(
    (readIfExists(path) ?? '').split(/\s+/)[0] ?? '',
  );
  const days = Math.trunc(seconds / 86400);
  const hours = Math.trunc((seconds % 86400) / 3600);
  const minutes = Math.trunc((seconds % 3600) / 60);
  if (days > 0) {
    return `${days}d ${hours}h`;
  }
  if (hours > 0) {
    return `${hours}h ${minutes}min`;
  }
  return `${minutes}min`;
};

export const readUptimeSeconds = (path = '/proc/uptime'): number => {
  return Math.trunc(
    parseLeadingNumber((readIfExists(path) ?? '').split(/\s+/)[0] ?? ''),
  );
};

// the deepest idle state's share of uptime: the numerically last
// stateN, its `time` (µs) / (uptime * 1e6) * 100, whole percent
export const readCpuIdlePercent = (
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
    .filter((name) => /^state\d+$/.test(name))
    .sort((first, second) => Number(first.slice(5)) - Number(second.slice(5)));

  const last = states.at(-1);
  if (last === undefined) {
    return 'n/a';
  }

  const idleMicroseconds = parseLeadingNumber(
    readIfExists(join(dir, last, 'time')) ?? '',
  );
  if (uptimeSec <= 0) {
    return '0%';
  }

  return `${formatFixedDecimals((idleMicroseconds / (uptimeSec * 1000000)) * 100, 0)}%`;
};

// the throttle count, 'n/a' when unreadable or empty.
export const readThrottleCount = (
  path = '/sys/devices/system/cpu/cpu0/thermal_throttle/core_throttle_count',
): string => {
  return (readIfExists(path) ?? 'n/a').replace(/\n+$/, '') || 'n/a';
};

// smartctl

// `smartctl -H -A` attribute table: name → raw 10th-field string,
// kept verbatim — no numeric coercion here, empty does not default
// either. the overall-health 'PASSED' lines are counted separately.
export const parseSmartctlOutput = (
  text: string,
): { attributes: Map<string, string>; passedCount: number } => {
  const attributes = new Map<string, string>();
  let passedCount = 0;
  for (const line of text.split('\n')) {
    if (line.includes('PASSED')) {
      passedCount++;
    }
    const fields = line.trim().split(/\s+/);
    // attribute rows: ID# NAME flag value worst thresh type updated when raw
    if (fields.length >= 10 && /^\d+$/.test(fields[0])) {
      if (!attributes.has(fields[1])) {
        attributes.set(fields[1], fields[9]);
      }
    }
  }
  return { attributes, passedCount };
};

export const readSmartctlOutput = async (
  context: ServerContext,
): Promise<string> => {
  try {
    return (
      await run([programPaths.smartctl, '-H', '-A', '/dev/sda'], {
        allowFail: true,
        runner: context.dependencies.runner,
        stderr: 'ignore',
      })
    ).stdout;
  } catch {
    return '';
  }
};

// sensors / df / top / ps / du

// the first 'Core 0: +N' match.
export const parseSensorsCore0Temperature = (text: string): number | null => {
  const match = /Core 0:\s+\+([0-9]+)/.exec(text);
  return match === null ? null : Number(match[1]);
};

export const readSensorsOutput = async (
  context: ServerContext,
): Promise<string> => {
  try {
    return (
      await run([programPaths.sensors], {
        allowFail: true,
        runner: context.dependencies.runner,
        stderr: 'ignore',
      })
    ).stdout;
  } catch {
    return '';
  }
};

// the single number of a --output= column (avail, pcent) — the digits
// of the last line. no digits → NaN: numeric compares against NaN are
// false, so a missing value never trips a threshold.
export const parseDfLastLineNumber = (text: string): number => {
  const last = text.replace(/\n+$/, '').split('\n').at(-1) ?? '';
  const digits = last.replace(/[^0-9]/g, '');
  return digits === '' ? NaN : Number(digits);
};

// the two numbers of the second line (used, size), truncated to
// integers
export const parseDfUsedAndSize = (
  text: string,
): { size: number; used: number } => {
  const line = text.split('\n')[1] ?? '';
  const fields = line
    .trim()
    .split(/\s+/)
    .map((field) => Math.trunc(parseLeadingNumber(field)));
  return { size: fields[1] ?? 0, used: fields[0] ?? 0 };
};

export const readDfOutput = async (
  context: ServerContext,
  args: string[],
): Promise<string> => {
  try {
    return (
      await run([programPaths.df, ...args], {
        allowFail: true,
        runner: context.dependencies.runner,
      })
    ).stdout;
  } catch {
    return '';
  }
};

// first process row of the second `top -bn2` snapshot whose comm
// misses the kernel/command exclusion prefix; the monitor's own pids
// are excluded too (see collectOwnProcessIds). "comm cpu%" or null.
const TOP_PROCESS_EXCLUSIONS =
  /^(kworker|ksoftirqd|kswapd|rcu|migration|jbd2|kcompactd|khugepaged|watchdog|irq|top|sudo|bash)/;

export const findTopProcess = (
  text: string,
  selfPids: ReadonlySet<number>,
): string | null => {
  let snapshotNumber = 0;
  for (const line of text.split('\n')) {
    if (/^ *PID/.test(line)) {
      snapshotNumber++;
      continue;
    }
    if (snapshotNumber !== 2) {
      continue;
    }

    const fields = line.trim().split(/\s+/);
    if (!/^[0-9]+$/.test(fields[0] ?? '')) {
      continue;
    }
    const pid = Number(fields[0]);

    const commandName = fields[11] ?? '';
    if (TOP_PROCESS_EXCLUSIONS.test(commandName) || selfPids.has(pid)) {
      continue;
    }

    return `${commandName} ${fields[8] ?? ''}%`;
  }
  return null;
};

export const readTopOutput = async (
  context: ServerContext,
): Promise<string> => {
  try {
    return (
      await run([programPaths.top, '-bn2', '-d1'], {
        allowFail: true,
        runner: context.dependencies.runner,
      })
    ).stdout;
  } catch {
    return '';
  }
};

// rss summed per comm, sorted descending, top 2 rendered "comm MB".
// args is read too: the .ts entries all run with comm 'node', so the
// script basename is recovered for the comm column.
const MEMORY_PROCESS_EXCLUSIONS = /^(check-|ps$|awk$|sort$|sudo$|bash$)/;

const processCommandName = (comm: string, args: string): string => {
  if (comm !== 'node') {
    return comm;
  }
  const match = /(?:^|\s)(\S+\.ts)(?=\s|$)/.exec(args);
  if (match === null) {
    return comm;
  }
  return match[1].split('/').pop() ?? comm;
};

export const parseTopMemoryProcesses = (
  text: string,
  selfPids: ReadonlySet<number>,
): string[] => {
  const sums = new Map<string, number>();
  const lines = text.split('\n');
  for (let lineIndex = 1; lineIndex < lines.length; lineIndex++) {
    const fields = lines[lineIndex].trim().split(/\s+/);
    if (fields.length < 4) {
      continue;
    }
    const [processIdText, rawCommandName, rssText] = fields;
    const comm = processCommandName(rawCommandName, fields.slice(3).join(' '));
    if (
      MEMORY_PROCESS_EXCLUSIONS.test(comm) ||
      selfPids.has(Number(processIdText))
    ) {
      continue;
    }
    sums.set(comm, (sums.get(comm) ?? 0) + parseLeadingNumber(rssText));
  }

  const rows = [...sums.entries()].map(([comm, sum]) => ({
    comm,
    line: `${sum} ${comm}`,
    num: sum,
  }));
  sortByNumberDescending(rows);

  return rows
    .slice(0, 2)
    .map((row) => `${row.comm} ${Math.trunc(row.num / 1024)}M`);
};

export const readPsOutput = async (context: ServerContext): Promise<string> => {
  try {
    return (
      await run([programPaths.ps, '-eo', 'pid,comm,rss,args'], {
        allowFail: true,
        runner: context.dependencies.runner,
      })
    ).stdout;
  } catch {
    return '';
  }
};

// du -xsm output ("size\tpath") sorted descending, top 2 rendered by
// the entry ("path NNNM" / "path N.NG")
export const parseDiskUsageOutput = (
  text: string,
): { path: string; size: number }[] => {
  const rows: { line: string; num: number; path: string }[] = [];
  for (const line of text.split('\n')) {
    if (line === '') {
      continue;
    }
    const fields = line.trim().split(/\s+/);
    rows.push({
      line,
      num: parseLeadingNumber(fields[0] ?? ''),
      path: fields.slice(1).join(' '),
    });
  }

  sortByNumberDescending(rows);
  return rows.slice(0, 2).map((row) => ({ path: row.path, size: row.num }));
};

export const readDiskUsageOutput = async (
  context: ServerContext,
): Promise<string> => {
  try {
    return (
      await run(
        [programPaths.du, '-xsm', '/var/log', '/var/lib', '/opt', '/home'],
        {
          allowFail: true,
          runner: context.dependencies.runner,
          stderr: 'ignore',
        },
      )
    ).stdout;
  } catch {
    return '';
  }
};

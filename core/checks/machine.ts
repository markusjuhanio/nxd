// core/checks/machine.ts — the machine half of check-extra2.inc
// (1fc8c82:dns/scripts/lib/check-extra2.inc:1-2, df --output=pcent) and
// the /proc + tool collectors/parsers shared by check-all.sh:43-77,
// 112-127,161-168 and check-details.sh:111-127,163-175. Raw readers and
// spawns here, pure parsers exported for tests; the output strings are
// shaped by the entries.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { compareVersion, fmtF } from '../pure/format.ts';
import { bin } from '../runtime/bin.ts';
import { run } from '../runtime/exec.ts';
import { readIfExists } from '../runtime/fsx.ts';

// awk numeric coercion of a field: leading numeric prefix, else 0.
const awkNum = (s: string): number => {
  const m =
    /^[ \t]*([+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?)/.exec(s);
  return m ? Number(m[1]) : 0;
};

// sort -rn on "num rest" lines: numeric desc on the leading number, ties
// fall to the last-resort whole-line compare which honors -r (desc).
const sortNumDesc = (rows: { line: string; num: number }[]): void => {
  rows.sort(
    (a, b) => b.num - a.num || (a.line < b.line ? 1 : a.line > b.line ? -1 : 0),
  );
};

// ---------- self pids ----------

// Own pid plus the ancestor chain walked via /proc/*/status PPid: —
// bash excluded the monitoring processes by name (check-all.sh:79,
// check-details.sh:114) but under Node their comm is `node`, which those
// lists cannot match; the pid exclusion reproduces the intent. Off-Linux
// (no /proc) the chain degrades to the process itself.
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

// check-all.sh:44 — awk '%d/%dMB' of (t-f-b-c-s)/1024 and t/1024 over
// MemTotal/MemFree/Buffers/Cached/SReclaimable. Missing fields are 0
// (unset awk vars).
export const parseMeminfo = (
  text: string,
): { totalMb: number; usedMb: number } => {
  const v: Record<string, number> = {};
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
    totalMb: Math.trunc(t / 1024),
    usedMb: Math.trunc(used / 1024),
  };
};

export const memInfo = (
  path = '/proc/meminfo',
): { totalMb: number; usedMb: number } => {
  return parseMeminfo(readIfExists(path) ?? '');
};

// check-all.sh:60 — `read L1 L5 L15 _ < /proc/loadavg`: the three string
// fields verbatim (compares use ${L15%.*} — the int part).
export const loadAvg = (
  path = '/proc/loadavg',
): { l1: string; l15: string; l5: string } => {
  const f = (readIfExists(path) ?? '').trim().split(/\s+/);
  return { l1: f[0] ?? '', l15: f[2] ?? '', l5: f[1] ?? '' };
};

// check-all.sh:63 / check-details.sh:115 — the avg300= value of the
// 'some' line ("0.00"), or null when the file is unreadable/missing the
// field (grep prints nothing → PSI:=0 in check-all, empty in details).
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

// check-all.sh:162 — uptime text: "%dd %dh" | "%dh %dmin" | "%dmin".
export const uptimeText = (path = '/proc/uptime'): string => {
  const sec = awkNum((readIfExists(path) ?? '').split(/\s+/)[0] ?? '');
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
  return Math.trunc(awkNum((readIfExists(path) ?? '').split(/\s+/)[0] ?? ''));
};

// check-all.sh:69-74 — deepest idle state's share of uptime:
// last stateN by sort -V, its `time` (µs) / (uptime * 1e6) * 100 → "%.0f%".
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
  const states = names.filter((n) => /^state/.test(n)).sort(compareVersion);
  const last = states.at(-1);
  if (last === undefined) {
    return 'n/a';
  }
  const t = awkNum(readIfExists(join(dir, last, 'time')) ?? '');
  if (uptimeSec <= 0) {
    return '0%';
  }
  return `${fmtF((t / (uptimeSec * 1000000)) * 100, 0)}%`;
};

// check-all.sh:76-77 — [ -r "$THR" ] && cat || echo n/a.
export const throttleCount = (
  path = '/sys/devices/system/cpu/cpu0/thermal_throttle/core_throttle_count',
): string => {
  return (readIfExists(path) ?? 'n/a').replace(/\n+$/, '') || 'n/a';
};

// ---------- smartctl ----------

// smartctl -H -A attribute table: name → raw $10 string (the bash keeps
// the field verbatim — `[ "$X" -lt N ]` errors on non-integers and
// `${X:-0}` substitutes only on empty). The overall-health 'PASSED'
// lines are counted separately (grep -c).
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
      await run([bin.smartctl, '-H', '-A', '/dev/sda'], {
        allowFail: true,
        runner: ctx.runner,
        stderr: 'ignore', // check-all.sh:53 / check-details.sh:116 2>/dev/null
      })
    ).stdout;
  } catch {
    return '';
  }
};

// ---------- sensors / df / free / top / ps / du ----------

// check-all.sh:50 — sensors | grep -oP 'Core 0:\s+\+\K[0-9]+' first match.
export const parseSensorsCore0 = (text: string): number | null => {
  const m = /Core 0:\s+\+([0-9]+)/.exec(text);
  return m === null ? null : Number(m[1]);
};

export const sensorsText = async (ctx: ServerContext): Promise<string> => {
  try {
    return (
      await run([bin.sensors], {
        allowFail: true,
        runner: ctx.runner,
        stderr: 'ignore', // 2>/dev/null
      })
    ).stdout;
  } catch {
    return '';
  }
};

// tail -n1 | tr -dc 0-9 — the single number of a --output= column
// (check-all.sh:47 avail, check-extra2.inc:1 pcent). No digits → NaN:
// bash's `[ "$X" -lt/gt N ]` on '' errors out (false), which NaN mirrors.
export const dfTailNumber = (text: string): number => {
  const last = text.replace(/\n+$/, '').split('\n').at(-1) ?? '';
  const digits = last.replace(/[^0-9]/g, '');
  return digits === '' ? NaN : Number(digits);
};

// df -BG/-BM --output=used,size | awk 'NR==2{gsub(/[GM]/,""); printf "%d/%d"}'
// → the two numbers of the second line (%d truncates).
export const dfUsedSize = (text: string): { size: number; used: number } => {
  const line = text.split('\n')[1] ?? '';
  const f = line
    .trim()
    .split(/\s+/)
    .map((s) => Math.trunc(awkNum(s)));
  return { size: f[1] ?? 0, used: f[0] ?? 0 };
};

export const dfText = async (
  ctx: ServerContext,
  args: string[],
): Promise<string> => {
  try {
    return (
      await run([bin.df, ...args], {
        allowFail: true,
        runner: ctx.runner,
      })
    ).stdout;
  } catch {
    return '';
  }
};

// free -m: Mem row $7 (available) and Swap row $3 (used) — check-all.sh:43,66.
// A missing row/field is NaN, not 0: bash $7=→'' makes `[ -lt N ]` error out
// (false), and ${SWAP:-0} then displays 0 — the entries map NaN accordingly.
export const parseFree = (
  text: string,
): { memAvail: number; swapUsed: number } => {
  let memAvail = NaN;
  let swapUsed = NaN;
  for (const line of text.split('\n')) {
    const f = line.trim().split(/\s+/);
    if (f[0] === 'Mem:') {
      memAvail = awkNum(f[6] ?? '');
    } else if (f[0] === 'Swap:') {
      swapUsed = awkNum(f[2] ?? '');
    }
  }
  return { memAvail, swapUsed };
};

export const freeText = async (ctx: ServerContext): Promise<string> => {
  try {
    return (
      await run([bin.free, '-m'], { allowFail: true, runner: ctx.runner })
    ).stdout;
  } catch {
    return '';
  }
};

// check-all.sh:79 — top -bn2 -d1, SECOND snapshot: first process row
// whose comm misses the kernel/command exclusion prefix; the bash name
// list is kept verbatim AND the monitor's own pids are excluded (see
// ownPidChain). Output: "comm cpu%" — or null (TOP shows n/a).
const TOP_EXCLUDE =
  /^(kworker|ksoftirqd|kswapd|rcu|migration|jbd2|kcompactd|khugepaged|watchdog|irq|top|check-all.sh|sudo|bash)/;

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
      await run([bin.top, '-bn2', '-d1'], {
        allowFail: true,
        runner: ctx.runner,
      })
    ).stdout;
  } catch {
    return '';
  }
};

// check-details.sh:114 — ps -eo comm,rss (bash: comm,rss; the pid column
// is the self-exclusion hook), comm misses the exclusion list, rss summed
// per comm, sort -rn, head -2 → "comm MB · comm MB". args is read too:
// the .ts entries all run with comm 'node', so the script basename is
// recovered for the comm column (bash's comm was the script name).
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
    sums.set(comm, (sums.get(comm) ?? 0) + awkNum(rssS));
  }
  const rows = [...sums.entries()].map(([comm, sum]) => ({
    comm,
    line: `${sum} ${comm}`,
    num: sum,
  }));
  sortNumDesc(rows);
  return rows.slice(0, 2).map((r) => `${r.comm} ${Math.trunc(r.num / 1024)}M`);
};

export const psText = async (ctx: ServerContext): Promise<string> => {
  try {
    return (
      await run([bin.ps, '-eo', 'pid,comm,rss,args'], {
        allowFail: true,
        runner: ctx.runner,
      })
    ).stdout;
  } catch {
    return '';
  }
};

// check-details.sh:124 — du -xsm output ("size\tpath") sorted -rn, top 2
// rendered by the entry ("path NNNM" / "path N.NG").
export const parseDu = (text: string): { path: string; size: number }[] => {
  const rows: { line: string; num: number; path: string }[] = [];
  for (const line of text.split('\n')) {
    if (line === '') {
      continue;
    }
    const f = line.trim().split(/\s+/);
    rows.push({
      line,
      num: awkNum(f[0] ?? ''),
      path: f.slice(1).join(' '),
    });
  }
  sortNumDesc(rows);
  return rows.slice(0, 2).map((r) => ({ path: r.path, size: r.num }));
};

export const duText = async (ctx: ServerContext): Promise<string> => {
  try {
    return (
      await run([bin.du, '-xsm', '/var/log', '/var/lib', '/opt', '/home'], {
        allowFail: true,
        runner: ctx.runner,
        stderr: 'ignore', // check-details.sh:124 2>/dev/null
      })
    ).stdout;
  } catch {
    return '';
  }
};

// ---------- log space (check-extra2.inc:1) ----------

export const logSpacePct = async (ctx: ServerContext): Promise<number> => {
  return dfTailNumber(await dfText(ctx, ['--output=pcent', '/var/log']));
};

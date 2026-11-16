// Tests for core/checks/machine.ts — the parsers behind check-all.sh:43-77,
//112-127,161-168 and check-details.sh:111-127,163-175.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  cpuIdlePct,
  dfTailNumber,
  dfUsedSize,
  loadAvg,
  parseDu,
  parseFree,
  parseMeminfo,
  parseSensorsCore0,
  parseSmartctl,
  psiAvg300,
  psTop,
  throttleCount,
  topProcess,
  uptimeText,
} from '../../../core/checks/machine.ts';

void test('parseMeminfo', () => {
  const text = [
    'MemTotal:       16384000 kB',
    'MemFree:         1024000 kB',
    'MemAvailable:    8192000 kB',
    'Buffers:          512000 kB',
    'Cached:          4096000 kB',
    'SwapCached:            0 kB',
    'SReclaimable:    1024000 kB',
  ].join('\n');
  // (16384000-1024000-512000-4096000-1024000)/1024 = 9500, total 16000
  assert.deepEqual(parseMeminfo(text), { totalMb: 16000, usedMb: 9500 });
  // missing fields read as 0 like unset awk vars
  assert.deepEqual(parseMeminfo('MemTotal: 102400 kB\n'), {
    totalMb: 100,
    usedMb: 100,
  });
});

void test('parseFree NaN on missing rows', () => {
  const full =
    '              total        used        free      shared  buff/cache   available\nMem:           15987        5200        1000         200        9787        8192\nSwap:           2047         100        1947\n';
  assert.deepEqual(parseFree(full), { memAvail: 8192, swapUsed: 100 });
  // no Mem:/Swap: row → NaN; a missing field awkNum('') → 0 (the entries
  // map NaN to the bash ''-test behavior, 0 flows through as a number)
  assert.ok(Number.isNaN(parseFree('').memAvail));
  assert.ok(Number.isNaN(parseFree('').swapUsed));
  assert.equal(parseFree('Mem: 1 2 3\n').memAvail, 0);
});

void test('dfTailNumber / dfUsedSize', () => {
  // --output=pcent: header + one ' NN%' row → all digits of the last line
  assert.equal(dfTailNumber('Use%\n  42%\n'), 42);
  assert.equal(dfTailNumber('Use%\n100%\n'), 100);
  assert.ok(Number.isNaN(dfTailNumber('no digits here\n')));
  assert.ok(Number.isNaN(dfTailNumber('')));
  // NR==2 row, G/M suffix stripped, %d truncates
  assert.deepEqual(dfUsedSize('     Used Size\n 50G 100G\n'), {
    size: 100,
    used: 50,
  });
  assert.deepEqual(dfUsedSize('   Used     Size\n512M 1024M\n'), {
    size: 1024,
    used: 512,
  });
  assert.deepEqual(dfUsedSize(''), { size: 0, used: 0 });
});

void test('loadAvg / psiAvg300 / uptimeText', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nxd-m-'));
  writeFileSync(join(dir, 'loadavg'), '0.52 0.61 1.02 2/345 6789\n');
  assert.deepEqual(loadAvg(join(dir, 'loadavg')), {
    l1: '0.52',
    l15: '1.02',
    l5: '0.61',
  });
  writeFileSync(
    join(dir, 'cpu'),
    'some avg10=0.10 avg60=0.20 avg300=12.34 total=999\nfull avg10=0.00 avg60=0.00 avg300=0.50 total=1\n',
  );
  assert.equal(psiAvg300(join(dir, 'cpu')), '12.34');
  assert.equal(psiAvg300(join(dir, 'missing')), null);
  writeFileSync(join(dir, 'uptime'), '12345.67 98765.43\n');
  // 12345.67 s → 0d 3h 25min
  assert.equal(uptimeText(join(dir, 'uptime')), '3h 25min');
  writeFileSync(join(dir, 'uptime2'), '90061.00 1 2\n');
  assert.equal(uptimeText(join(dir, 'uptime2')), '1d 1h');
  writeFileSync(join(dir, 'uptime3'), '300.9 1 2\n');
  assert.equal(uptimeText(join(dir, 'uptime3')), '5min');
});

void test('cpuIdlePct / throttleCount', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nxd-m-'));
  const cpuidle = join(dir, 'cpuidle');
  mkdirSync(join(cpuidle, 'state0'), { recursive: true });
  mkdirSync(join(cpuidle, 'state10'), { recursive: true });
  writeFileSync(join(cpuidle, 'state0', 'time'), '1000000\n');
  writeFileSync(join(cpuidle, 'state10', 'time'), '2500000\n');
  // sort -V picks state10 (deepest); 2.5e6/(100*1e6)*100 = 2.5 → %.0f → 2 (ties-even n/a here)
  assert.equal(cpuIdlePct(100, cpuidle), '2%');
  assert.equal(cpuIdlePct(100, join(dir, 'nope')), 'n/a');
  const thr = join(dir, 'thr');
  writeFileSync(thr, '7\n');
  assert.equal(throttleCount(thr), '7');
  assert.equal(throttleCount(join(dir, 'missing')), 'n/a');
  writeFileSync(thr, '');
  assert.equal(throttleCount(thr), 'n/a'); // empty → ${THR:-n/a}
});

void test('parseSmartctl keeps raw $10 strings', () => {
  const text = [
    'SMART overall-health self-assessment test result: PASSED',
    'ID# ATTRIBUTE_NAME          FLAG     VALUE WORST THRESH TYPE      UPDATED  WHEN_FAILED RAW_VALUE',
    '  5 Reallocated_Sector_Ct   0x0033   100   100   010    Pre-fail  Always       -       0',
    '  9 Power_On_Hours          0x0032   099   099   000    Old_age   Always       -       12345',
    '194 Temperature_Celsius     0x0022   045   045   000    Old_age   Always       -       45',
    '231 Remaining_Lifetime_Perc 0x0032   085   085   000    Old_age   Always       -       85',
    '241 Total_Erase_Count       0x0032   100   100   000    Old_age   Always       -       999',
    '245 Program_Fail_Cnt_Total  0x0032   100   100   000    Old_age   Always       -       0',
    '246 Erase_Fail_Count_Total  0x0032   100   100   000    Old_age   Always       -       0',
  ].join('\n');
  const sm = parseSmartctl(text);
  assert.equal(sm.passed, 1);
  assert.equal(sm.attrs.get('Remaining_Lifetime_Perc'), '85');
  assert.equal(sm.attrs.get('Temperature_Celsius'), '45');
  assert.equal(sm.attrs.get('Reallocated_Sector_Ct'), '0');
  assert.equal(parseSmartctl('').passed, 0);
});

void test('parseSensorsCore0 / parseDu / psTop / topProcess', () => {
  assert.equal(
    parseSensorsCore0('Core 0:        +42.0°C  (high = +85.0°C)\n'),
    42,
  );
  assert.equal(parseSensorsCore0('no match\n'), null);
  const du = '500\t/var/log\n1500\t/opt\n900\t/var/lib\n';
  assert.deepEqual(parseDu(du), [
    { path: '/opt', size: 1500 },
    { path: '/var/lib', size: 900 },
  ]);
  // ps -eo pid,comm,rss,args: node entries recover the .ts basename;
  // self pids are excluded on top of the bash name list
  const ps = [
    '    PID COMMAND         RSS COMMAND',
    '   10 check-details.t 9000 node /opt/nxd/dns/scripts/check/check-details.ts',
    '   11 node           8000 node /opt/nxd/dns/scripts/system/live.ts',
    '   12 pihole-FTL    70000 /usr/bin/pihole-FTL',
    '   13 bash           5000 bash',
    '   14 awk             100 awk {print}',
  ].join('\n');
  const self = new Set([10]);
  // sums: check-details.t excluded (check- prefix AND self pid), bash/awk
  // excluded by name, live.ts + pihole-FTL remain → live.ts 7M, pihole 68M
  assert.deepEqual(psTop(ps, self), ['pihole-FTL 68M', 'live.ts 7M']);
  const top = [
    'top - 12:00:01 up 1 day',
    '  PID USER      PR  NI    VIRT    RES    SHR S  %CPU  %MEM     TIME+ COMMAND',
    '    1 root      20   0  100000  50000  10000 S   0.0   1.0   0:01.00 systemd',
    'top - 12:00:02 up 1 day',
    '  PID USER      PR  NI    VIRT    RES    SHR S  %CPU  %MEM     TIME+ COMMAND',
    '  100 root      20   0  200000 900000  10000 R  12.5   2.0   0:05.00 nginx',
    '  101 root      20   0  200000 800000  10000 S   3.0   2.0   0:05.00 kworker/0:1',
  ].join('\n');
  assert.equal(topProcess(top, new Set()), 'nginx 12.5%');
  assert.equal(topProcess('garbage\n', new Set()), null);
});

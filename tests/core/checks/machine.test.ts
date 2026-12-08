// Tests for core/checks/machine.ts — the parsers behind check-all
// and check-details.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  findTopProcess,
  parseDfLastLineNumber,
  parseDfUsedAndSize,
  parseDiskUsageOutput,
  parseMemoryInfo,
  parseSensorsCore0Temperature,
  parseSmartctlOutput,
  parseTopMemoryProcesses,
  readCpuIdlePercent,
  readLoadAverages,
  readPressureStallAverage300,
  readThrottleCount,
  readUptimeText,
} from '../../../core/checks/machine.ts';

void test('parseMemoryInfo', () => {
  const text = [
    'MemTotal:       16384000 kB',
    'MemFree:         1024000 kB',
    'MemAvailable:    8192000 kB',
    'Buffers:          512000 kB',
    'Cached:          4096000 kB',
    'SwapCached:            0 kB',
    'SReclaimable:    1024000 kB',
    'SwapTotal:       2097152 kB',
    'SwapFree:        1994752 kB',
  ].join('\n');
  // (16384000-1024000-512000-4096000-1024000)/1024 = 9500, total 16000;
  // available 8000, swap used (2097152-1994752)/1024 = 100
  assert.deepEqual(parseMemoryInfo(text), {
    memoryAvailableMegabytes: 8000,
    swapUsedMegabytes: 100,
    totalMegabytes: 16000,
    usedMegabytes: 9500,
  });
  // missing used-fields read as 0 like unset awk vars; missing
  // MemAvailable/SwapTotal → null (the free-row-missing case)
  assert.deepEqual(parseMemoryInfo('MemTotal: 102400 kB\n'), {
    memoryAvailableMegabytes: null,
    swapUsedMegabytes: null,
    totalMegabytes: 100,
    usedMegabytes: 100,
  });
  // empty file → zeros + nulls
  assert.deepEqual(parseMemoryInfo(''), {
    memoryAvailableMegabytes: null,
    swapUsedMegabytes: null,
    totalMegabytes: 0,
    usedMegabytes: 0,
  });
});

void test('parseDfLastLineNumber / parseDfUsedAndSize', () => {
  // --output=pcent: header + one ' NN%' row → all digits of the last line
  assert.equal(parseDfLastLineNumber('Use%\n  42%\n'), 42);
  assert.equal(parseDfLastLineNumber('Use%\n100%\n'), 100);
  assert.ok(Number.isNaN(parseDfLastLineNumber('no digits here\n')));
  assert.ok(Number.isNaN(parseDfLastLineNumber('')));
  // NR==2 row, G/M suffix stripped, %d truncates
  assert.deepEqual(parseDfUsedAndSize('     Used Size\n 50G 100G\n'), {
    size: 100,
    used: 50,
  });
  assert.deepEqual(parseDfUsedAndSize('   Used     Size\n512M 1024M\n'), {
    size: 1024,
    used: 512,
  });
  assert.deepEqual(parseDfUsedAndSize(''), { size: 0, used: 0 });
});

void test('readLoadAverages / readPressureStallAverage300 / readUptimeText', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nxd-m-'));
  writeFileSync(join(dir, 'loadavg'), '0.52 0.61 1.02 2/345 6789\n');
  assert.deepEqual(readLoadAverages(join(dir, 'loadavg')), {
    fifteenMinutes: '1.02',
    fiveMinutes: '0.61',
    oneMinute: '0.52',
  });
  writeFileSync(
    join(dir, 'cpu'),
    'some avg10=0.10 avg60=0.20 avg300=12.34 total=999\nfull avg10=0.00 avg60=0.00 avg300=0.50 total=1\n',
  );
  assert.equal(readPressureStallAverage300(join(dir, 'cpu')), '12.34');
  assert.equal(readPressureStallAverage300(join(dir, 'missing')), null);
  writeFileSync(join(dir, 'uptime'), '12345.67 98765.43\n');
  // 12345.67 s → 0d 3h 25min
  assert.equal(readUptimeText(join(dir, 'uptime')), '3h 25min');
  writeFileSync(join(dir, 'uptime2'), '90061.00 1 2\n');
  assert.equal(readUptimeText(join(dir, 'uptime2')), '1d 1h');
  writeFileSync(join(dir, 'uptime3'), '300.9 1 2\n');
  assert.equal(readUptimeText(join(dir, 'uptime3')), '5min');
});

void test('readCpuIdlePercent / readThrottleCount', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nxd-m-'));
  const cpuidle = join(dir, 'cpuidle');
  mkdirSync(join(cpuidle, 'state0'), { recursive: true });
  mkdirSync(join(cpuidle, 'state10'), { recursive: true });
  writeFileSync(join(cpuidle, 'state0', 'time'), '1000000\n');
  writeFileSync(join(cpuidle, 'state10', 'time'), '2500000\n');
  // sort -V picks state10 (deepest); 2.5e6/(100*1e6)*100 = 2.5 → %.0f → 2 (ties-even n/a here)
  assert.equal(readCpuIdlePercent(100, cpuidle), '2%');
  assert.equal(readCpuIdlePercent(100, join(dir, 'nope')), 'n/a');
  const thr = join(dir, 'thr');
  writeFileSync(thr, '7\n');
  assert.equal(readThrottleCount(thr), '7');
  assert.equal(readThrottleCount(join(dir, 'missing')), 'n/a');
  writeFileSync(thr, '');
  assert.equal(readThrottleCount(thr), 'n/a'); // empty → ${THR:-n/a}
});

void test('parseSmartctlOutput keeps raw $10 strings', () => {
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
  const smartctlStatus = parseSmartctlOutput(text);
  assert.equal(smartctlStatus.passedCount, 1);
  assert.equal(smartctlStatus.attributes.get('Remaining_Lifetime_Perc'), '85');
  assert.equal(smartctlStatus.attributes.get('Temperature_Celsius'), '45');
  assert.equal(smartctlStatus.attributes.get('Reallocated_Sector_Ct'), '0');
  assert.equal(parseSmartctlOutput('').passedCount, 0);
});

void test('parseSensorsCore0Temperature / parseDiskUsageOutput / parseTopMemoryProcesses / findTopProcess', () => {
  assert.equal(
    parseSensorsCore0Temperature('Core 0:        +42.0°C  (high = +85.0°C)\n'),
    42,
  );
  assert.equal(parseSensorsCore0Temperature('no match\n'), null);
  const du = '500\t/var/log\n1500\t/opt\n900\t/var/lib\n';
  assert.deepEqual(parseDiskUsageOutput(du), [
    { path: '/opt', size: 1500 },
    { path: '/var/lib', size: 900 },
  ]);
  // ps -eo pid,comm,rss,args: node entries recover the .ts basename;
  // self pids are excluded on top of the bash name list
  const ps = [
    '    PID COMMAND         RSS COMMAND',
    '   10 check-details.t 9000 node /opt/nxd/commands/checks/check-details.ts',
    '   11 node           8000 node /opt/nxd/commands/system/live.ts',
    '   12 dnsdist      70000 /usr/bin/dnsdist',
    '   13 bash           5000 bash',
    '   14 awk             100 awk {print}',
  ].join('\n');
  const self = new Set([10]);
  // sums: check-details.t excluded (check- prefix AND self pid), bash/awk
  // excluded by name, live.ts + dnsdist remain → dnsdist 68M, live.ts 7M
  assert.deepEqual(parseTopMemoryProcesses(ps, self), [
    'dnsdist 68M',
    'live.ts 7M',
  ]);
  const top = [
    'top - 12:00:01 up 1 day',
    '  PID USER      PR  NI    VIRT    RES    SHR S  %CPU  %MEM     TIME+ COMMAND',
    '    1 root      20   0  100000  50000  10000 S   0.0   1.0   0:01.00 systemd',
    'top - 12:00:02 up 1 day',
    '  PID USER      PR  NI    VIRT    RES    SHR S  %CPU  %MEM     TIME+ COMMAND',
    '  100 root      20   0  200000 900000  10000 R  12.5   2.0   0:05.00 nginx',
    '  101 root      20   0  200000 800000  10000 S   3.0   2.0   0:05.00 kworker/0:1',
  ].join('\n');
  assert.equal(findTopProcess(top, new Set()), 'nginx 12.5%');
  assert.equal(findTopProcess('garbage\n', new Set()), null);
});

// Tests for core/checks/iptag.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createIpTagger } from '../../../core/checks/iptag.ts';
import { programPaths } from '../../../core/runtime/bin.ts';
import { makeCtx, makeRunner, type SpawnHandler } from '../../helpers.ts';

// config.env DOMAIN=example.com; domain dig → home ip; -x digs → PTR names.
const tagger = async (
  ptrs: Record<string, string>,
  domainAnswer = '93.184.216.34\n',
) => {
  const { ctx } = makeCtx({ configEnv: 'DOMAIN=example.com\n' });
  const dig: SpawnHandler = (argv) => {
    const a = argv.join(' ');
    if (a.includes('-x ')) {
      const ip = argv[argv.indexOf('-x') + 1];
      return { stdout: ptrs[ip] ?? '' };
    }
    return { stdout: domainAnswer };
  };
  const { runner } = makeRunner({ [programPaths.dig]: dig });
  ctx.dependencies.runner = runner;
  return createIpTagger(ctx);
};

void test('home ip short-circuits the PTR lookup', async () => {
  const t = await tagger({ '93.184.216.34': 'should-not-be-used.example.' });
  assert.equal(await t.tagIp('93.184.216.34'), 'home');
});

void test('suffix table in bash case order', async () => {
  const t = await tagger({
    '1.1.1.1': 'mail.example.com.\n', // no suffix → last-two-labels
    '10.0.0.10': 'host123.45.in-addr.dyn.dnainternet.fi.\n',
    '10.0.0.11': 'ec2-1-2-3-4.compute-1.amazonaws.com.\n',
    '10.0.0.12': 'static.123-45-67-89.hetzner.com.\n', // *hetzner*
    '10.0.0.13': 'scanner-1.censys.io.\n',
    '10.0.0.14': 'pool-1-2-3-4.nyc.shodan.io.\n',
    '10.0.0.9': 'kapsi.fi.elisa.fi.\n', // *elisa* anywhere
    '8.8.8.8': 'dns.google.com.\n',
    '9.9.9.9': 'dns9.quad9.net.\n',
  });
  assert.equal(await t.tagIp('8.8.8.8'), 'Google'); // *.google.com
  assert.equal(await t.tagIp('10.0.0.9'), 'Elisa'); // *elisa*
  assert.equal(await t.tagIp('10.0.0.10'), 'DNA'); // *dnainternet.fi
  assert.equal(await t.tagIp('10.0.0.11'), 'AWS'); // *amazonaws.com
  assert.equal(await t.tagIp('10.0.0.12'), 'Hetzner'); // *hetzner*
  assert.equal(await t.tagIp('10.0.0.13'), 'Censys');
  assert.equal(await t.tagIp('10.0.0.14'), 'Shodan');
  // last-two-labels fallback, cut to 10 chars
  assert.equal(await t.tagIp('9.9.9.9'), 'quad9.net');
  assert.equal(await t.tagIp('1.1.1.1'), 'example.co');
});

void test('unanchored *googleusercontent.com and empty results', async () => {
  const t = await tagger({
    '5.5.5.5': 'something.googleusercontent.com.\n', // *googleusercontent.com
    '6.6.6.6': '\nnot-a-ptr.example.\n', // first line empty → head -n1 ''
    '7.7.7.7': '', // no PTR → '-'
  });
  assert.equal(await t.tagIp('5.5.5.5'), 'Google');
  assert.equal(await t.tagIp('6.6.6.6'), '-');
  assert.equal(await t.tagIp('7.7.7.7'), '-');
});

void test('single-label host prints whole (cut 10), cache dedups digs', async () => {
  let digs = 0;
  const { ctx } = makeCtx({ configEnv: 'DOMAIN=example.com\n' });
  const { runner } = makeRunner({
    [programPaths.dig]: (argv) => {
      digs++;
      if (argv.includes('-x')) {
        return { stdout: 'singlelabel.\n' };
      }
      return { stdout: '93.184.216.34\n' };
    },
  });
  ctx.dependencies.runner = runner;
  const t = await createIpTagger(ctx);
  assert.equal(await t.tagIp('2.2.2.2'), 'singlelabe'); // 'singlelabel' cut to 10
  assert.equal(await t.tagIp('2.2.2.2'), 'singlelabe');
  // 1 domain dig + 1 -x dig (cached second call)
  assert.equal(digs, 2);
});

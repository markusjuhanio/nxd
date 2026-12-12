// Tests for core/profiles/mobileconfig.ts — expected plist bytes are transcribed
// line-by-line from update-profile; uuid state from the same script.
import assert from 'node:assert/strict';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  buildProfileIdentifier,
  formatProfileTitle,
  readOrCreateProfileUuids,
  readRequiredDomain,
  renderMobileconfig,
} from '../../../core/profiles/mobileconfig.ts';
import { makeCtx } from '../../helpers.ts';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const OPTS = {
  configurationUuid: '66666666-7777-8888-9999-000000000000',
  dohUrl: 'https://s1.example.com/dns-query',
  id: 'fi.nxd.dns.a1x.liisa.default',
  payloadUuid: '11111111-2222-3333-4444-555555555555',
  profile: 'default',
  title: 'nxd.fi – Liisa (Recommended)',
} as const;

void test('renderMobileconfig default profile', () => {
  // verbatim, $FAILOVER expanded; ServerURL
  // is the full DoH URL since roadmap 4f (SNI is the credential)
  const expected = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>PayloadContent</key><array><dict>
<key>DNSSettings</key><dict>
<key>DNSProtocol</key><string>HTTPS</string>
<key>ServerURL</key><string>https://s1.example.com/dns-query</string>
<key>AllowFailover</key><true/>
</dict>
<key>PayloadDisplayName</key><string>nxd.fi – Liisa (Recommended)</string>
<key>PayloadIdentifier</key><string>fi.nxd.dns.a1x.liisa.default.doh</string>
<key>PayloadType</key><string>com.apple.dnsSettings.managed</string>
<key>PayloadUUID</key><string>11111111-2222-3333-4444-555555555555</string>
<key>PayloadVersion</key><integer>1</integer>
</dict></array>
<key>PayloadDisplayName</key><string>nxd.fi – Liisa (Recommended)</string>
<key>PayloadDescription</key><string>DNS over HTTPS</string>
<key>PayloadIdentifier</key><string>fi.nxd.dns.a1x.liisa.default</string>
<key>PayloadType</key><string>Configuration</string>
<key>PayloadScope</key><string>System</string>
<key>PayloadUUID</key><string>66666666-7777-8888-9999-000000000000</string>
<key>PayloadVersion</key><integer>1</integer>
</dict></plist>
`;
  assert.equal(renderMobileconfig(OPTS), expected);
});

void test('renderMobileconfig kids leaves the failover line blank', () => {
  // kids → $FAILOVER expands to nothing, the
  // line stays empty; ServerURL is the full DoH URL (built
  // from sni= since roadmap 4f)
  const xml = renderMobileconfig({
    ...OPTS,
    dohUrl: 'https://s2.example.com/dns-query',
    id: 'fi.nxd.dns.a1x.liisa.kids',
    profile: 'kids',
    title: 'nxd.fi – Liisa (Kids)',
  });
  assert.ok(xml.includes('<string>https://s2.example.com/dns-query</string>'));
  assert.ok(!xml.includes('AllowFailover'));
  assert.ok(xml.includes('\n\n</dict>\n<key>PayloadDisplayName'));
  assert.ok(xml.includes('<string>fi.nxd.dns.a1x.liisa.kids.doh</string>'));
  assert.ok(xml.includes('<string>fi.nxd.dns.a1x.liisa.kids</string>'));
  assert.ok(xml.endsWith('</dict></plist>\n'));
});

void test('buildProfileIdentifier', () => {
  assert.equal(
    buildProfileIdentifier('a1x', 'liisa', 'default'),
    'fi.nxd.dns.a1x.liisa.default',
  );
  assert.equal(
    buildProfileIdentifier('unknown', 'ghost', 'kids'),
    'fi.nxd.dns.unknown.ghost.kids',
  );
});

void test('formatProfileTitle', () => {
  // first-char upper; default → Recommended
  assert.equal(
    formatProfileTitle('liisa', 'default'),
    'nxd.fi – Liisa (Recommended)',
  );
  assert.equal(formatProfileTitle('liisa', 'kids'), 'nxd.fi – Liisa (Kids)');
  assert.equal(
    formatProfileTitle('anna', 'default'),
    'nxd.fi – Anna (Recommended)',
  );
  assert.equal(formatProfileTitle('solo', 'work'), 'nxd.fi – Solo (Work)');
});

void test('readOrCreateProfileUuids creates and reuses state', () => {
  const { ctx } = makeCtx();
  // point at a not-yet-created dir so the mkdir -p mode is observable
  ctx.profileStateDir = join(ctx.profileStateDir, 'state');
  const [u1, u2] = readOrCreateProfileUuids(ctx, 'a1x', 'liisa', 'kids');
  assert.match(u1, UUID_RE);
  assert.match(u2, UUID_RE);
  assert.notEqual(u1, u2);
  const state = join(ctx.profileStateDir, 'a1x-liisa-kids.uuid');
  assert.equal(readFileSync(state, 'utf8'), `${u1}\n${u2}\n`);
  assert.equal(statSync(state).mode & 0o777, 0o600);
  assert.equal(statSync(ctx.profileStateDir).mode & 0o777, 0o700);
  // second call reuses the same uuids
  assert.deepEqual(readOrCreateProfileUuids(ctx, 'a1x', 'liisa', 'kids'), [
    u1,
    u2,
  ]);
});

void test('readOrCreateProfileUuids rewrites an empty state file', () => {
  const { ctx } = makeCtx();
  const state = join(ctx.profileStateDir, 'a1x-liisa-kids.uuid');
  writeFileSync(state, '');
  const [u1] = readOrCreateProfileUuids(ctx, 'a1x', 'liisa', 'kids');
  assert.match(u1, UUID_RE);
  assert.equal(readFileSync(state, 'utf8').split('\n').length, 3);
});

void test('readOrCreateProfileUuids regenerates a malformed state file', () => {
  const { ctx } = makeCtx();
  const state = join(ctx.profileStateDir, 'a1x-liisa-kids.uuid');
  // two valid uuid lines are reused verbatim
  const u1 = '11111111-2222-3333-4444-555555555555';
  const u2 = '66666666-7777-8888-9999-000000000000';
  writeFileSync(state, `${u1}\n${u2}\n`);
  assert.deepEqual(readOrCreateProfileUuids(ctx, 'a1x', 'liisa', 'kids'), [
    u1,
    u2,
  ]);
  // anything else regenerates a fresh pair and rewrites the file
  for (const bad of ['aaa\nbbb\nccc\n', 'onlyone\n']) {
    writeFileSync(state, bad);
    const [v1, v2] = readOrCreateProfileUuids(ctx, 'a1x', 'liisa', 'kids');
    assert.match(v1, UUID_RE);
    assert.match(v2, UUID_RE);
    assert.equal(readFileSync(state, 'utf8'), `${v1}\n${v2}\n`);
  }
});

void test('readRequiredDomain returns DOMAIN or throws on missing/empty', () => {
  const { ctx } = makeCtx({ configEnv: 'DOMAIN=dns.example.com\n' });
  assert.equal(readRequiredDomain(ctx), 'dns.example.com');

  const { ctx: emptyCtx } = makeCtx({ configEnv: 'ROOT_DOMAIN=example.org\n' });
  assert.throws(
    () => readRequiredDomain(emptyCtx),
    /DOMAIN missing in config\.env/,
  );

  const { ctx: missingCtx } = makeCtx({});
  assert.throws(
    () => readRequiredDomain(missingCtx),
    /DOMAIN missing in config\.env/,
  );
});

// Tests for core/profiles/mobileconfig.ts — expected plist bytes are transcribed
// line-by-line from update-profile.sh:46-70; uuid state from :30-36.
import assert from 'node:assert/strict';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  profileId,
  profileTitle,
  profileUuids,
  renderMobileconfig,
} from '../../../core/profiles/mobileconfig.ts';
import { makeCtx } from '../../helpers.ts';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const OPTS = {
  dohUrl: 'https://s1.example.com:8443/dns-query',
  id: 'fi.nxd.dns.a1x.a1x_liisa.default',
  prof: 'default',
  title: 'nxd.fi – Liisa (Recommended)',
  uuid1: '11111111-2222-3333-4444-555555555555',
  uuid2: '66666666-7777-8888-9999-000000000000',
} as const;

void test('renderMobileconfig default profile', () => {
  // update-profile.sh:46-70 verbatim, $FAILOVER expanded (:54); ServerURL
  // is the full DoH URL since roadmap 4f (SNI is the credential)
  const expected = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>PayloadContent</key><array><dict>
<key>DNSSettings</key><dict>
<key>DNSProtocol</key><string>HTTPS</string>
<key>ServerURL</key><string>https://s1.example.com:8443/dns-query</string>
<key>AllowFailover</key><true/>
</dict>
<key>PayloadDisplayName</key><string>nxd.fi – Liisa (Recommended)</string>
<key>PayloadIdentifier</key><string>fi.nxd.dns.a1x.a1x_liisa.default.doh</string>
<key>PayloadType</key><string>com.apple.dnsSettings.managed</string>
<key>PayloadUUID</key><string>11111111-2222-3333-4444-555555555555</string>
<key>PayloadVersion</key><integer>1</integer>
</dict></array>
<key>PayloadDisplayName</key><string>nxd.fi – Liisa (Recommended)</string>
<key>PayloadDescription</key><string>DNS over HTTPS</string>
<key>PayloadIdentifier</key><string>fi.nxd.dns.a1x.a1x_liisa.default</string>
<key>PayloadType</key><string>Configuration</string>
<key>PayloadScope</key><string>System</string>
<key>PayloadUUID</key><string>66666666-7777-8888-9999-000000000000</string>
<key>PayloadVersion</key><integer>1</integer>
</dict></plist>
`;
  assert.equal(renderMobileconfig(OPTS), expected);
});

void test('renderMobileconfig kids leaves the failover line blank', () => {
  // update-profile.sh:41,54 — kids → $FAILOVER expands to nothing, the
  // line stays empty; ServerURL is the full DoH URL (:19,:53 build it
  // from sni= since roadmap 4f)
  const xml = renderMobileconfig({
    ...OPTS,
    dohUrl: 'https://s2.example.com:8443/dns-query',
    id: 'fi.nxd.dns.a1x.a1x_liisa.kids',
    prof: 'kids',
    title: 'nxd.fi – Liisa (Kids)',
  });
  assert.ok(
    xml.includes('<string>https://s2.example.com:8443/dns-query</string>'),
  );
  assert.ok(!xml.includes('AllowFailover'));
  assert.ok(xml.includes('\n\n</dict>\n<key>PayloadDisplayName'));
  assert.ok(xml.includes('<string>fi.nxd.dns.a1x.a1x_liisa.kids.doh</string>'));
  assert.ok(xml.includes('<string>fi.nxd.dns.a1x.a1x_liisa.kids</string>'));
  assert.ok(xml.endsWith('</dict></plist>\n'));
});

void test('profileId', () => {
  // update-profile.sh:26
  assert.equal(
    profileId('a1x', 'a1x_liisa', 'default'),
    'fi.nxd.dns.a1x.a1x_liisa.default',
  );
  assert.equal(
    profileId('unknown', 'ghost', 'kids'),
    'fi.nxd.dns.unknown.ghost.kids',
  );
});

void test('profileTitle', () => {
  // update-profile.sh:27 — ${USR#${ACCT}_} strip + ${var^} first-char
  // upper; default → Recommended
  assert.equal(
    profileTitle('a1x_liisa', 'a1x', 'default'),
    'nxd.fi – Liisa (Recommended)',
  );
  assert.equal(
    profileTitle('a1x_liisa', 'a1x', 'kids'),
    'nxd.fi – Liisa (Kids)',
  );
  assert.equal(
    profileTitle('b2y_anna', 'b2y', 'default'),
    'nxd.fi – Anna (Recommended)',
  );
  // acct "unknown" never prefixes the user id → full id kept
  assert.equal(
    profileTitle('a1x_liisa', 'unknown', 'default'),
    'nxd.fi – A1x_liisa (Recommended)',
  );
  // user id without the acct_ prefix stays whole
  assert.equal(profileTitle('solo', 'a1x', 'work'), 'nxd.fi – Solo (Work)');
});

void test('profileUuids creates and reuses state', () => {
  const { ctx } = makeCtx();
  // point at a not-yet-created dir so the mkdir -p mode is observable
  ctx.profileStateDir = join(ctx.profileStateDir, 'state');
  const [u1, u2] = profileUuids(ctx, 'a1x_liisa', 'kids');
  assert.match(u1, UUID_RE);
  assert.match(u2, UUID_RE);
  assert.notEqual(u1, u2);
  const state = join(ctx.profileStateDir, 'a1x_liisa-kids.uuid');
  assert.equal(readFileSync(state, 'utf8'), `${u1}\n${u2}\n`);
  assert.equal(statSync(state).mode & 0o777, 0o600);
  assert.equal(statSync(ctx.profileStateDir).mode & 0o777, 0o700);
  // second call reuses the same uuids
  assert.deepEqual(profileUuids(ctx, 'a1x_liisa', 'kids'), [u1, u2]);
});

void test('profileUuids rewrites an empty state file', () => {
  const { ctx } = makeCtx();
  const state = join(ctx.profileStateDir, 'a1x_liisa-kids.uuid');
  writeFileSync(state, '');
  const [u1] = profileUuids(ctx, 'a1x_liisa', 'kids');
  assert.match(u1, UUID_RE);
  assert.equal(readFileSync(state, 'utf8').split('\n').length, 3);
});

void test('profileUuids keeps existing lines 1-2', () => {
  const { ctx } = makeCtx();
  const state = join(ctx.profileStateDir, 'a1x_liisa-kids.uuid');
  writeFileSync(state, 'aaa\nbbb\nccc\n');
  assert.deepEqual(profileUuids(ctx, 'a1x_liisa', 'kids'), ['aaa', 'bbb']);
  // a one-line file leaves the second uuid empty (sed -n 2p parity)
  writeFileSync(state, 'onlyone\n');
  assert.deepEqual(profileUuids(ctx, 'a1x_liisa', 'kids'), ['onlyone', '']);
});

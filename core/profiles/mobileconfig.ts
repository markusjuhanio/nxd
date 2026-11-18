// core/profiles/mobileconfig.ts — the iOS DoH .mobileconfig render + S/MIME sign +
// install (ports update-profile.sh:26-83). First consumers are the S4d
// entries update-profile.ts / update-all-profiles.ts; S7 callers reuse it.
import { randomUUID } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { certEnddate } from '../checks/probes.ts';
import { bin } from '../runtime/bin.ts';
import { parseEnvFile } from '../runtime/config.ts';
import { NxdError } from '../runtime/errors.ts';
import { run } from '../runtime/exec.ts';
import { readIfExists } from '../runtime/fsx.ts';
import { luaField } from '../users/users.ts';

// update-profile.sh:26 — fi.nxd.dns.<acct>.<usr>.<prof>
export const profileId = (acct: string, usr: string, prof: string): string => {
  return `fi.nxd.dns.${acct}.${usr}.${prof}`;
};

// update-profile.sh:27 — "nxd.fi – <Name> (<Recommended|Prof>)":
// ${USR#${ACCT}_} strips the "<acct>_" prefix, ${var^} uppercases the
// first char, 'default' displays as Recommended.
export const profileTitle = (
  usr: string,
  acct: string,
  prof: string,
): string => {
  const name = usr.startsWith(`${acct}_`) ? usr.slice(acct.length + 1) : usr;
  const cap = (s: string) => (s === '' ? s : s[0].toUpperCase() + s.slice(1));
  const kind = prof === 'default' ? 'Recommended' : cap(prof);
  return `nxd.fi – ${cap(name)} (${kind})`;
};

// update-profile.sh:46-70 — the heredoc, byte-identical. ServerURL keeps
// a single slash: bash's path="/\K… grep (:19) consumed the stored
// leading slash, so dohPath arrives slash-less and :53 adds one back.
// kids leaves the $FAILOVER line blank (:41,54).
export const renderMobileconfig = (o: {
  dohPath: string;
  domain: string;
  id: string;
  prof: string;
  title: string;
  uuid1: string;
  uuid2: string;
}): string => {
  const failover = o.prof === 'kids' ? '' : '<key>AllowFailover</key><true/>';
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>PayloadContent</key><array><dict>
<key>DNSSettings</key><dict>
<key>DNSProtocol</key><string>HTTPS</string>
<key>ServerURL</key><string>https://${o.domain}/${o.dohPath}</string>
${failover}
</dict>
<key>PayloadDisplayName</key><string>${o.title}</string>
<key>PayloadIdentifier</key><string>${o.id}.doh</string>
<key>PayloadType</key><string>com.apple.dnsSettings.managed</string>
<key>PayloadUUID</key><string>${o.uuid1}</string>
<key>PayloadVersion</key><integer>1</integer>
</dict></array>
<key>PayloadDisplayName</key><string>${o.title}</string>
<key>PayloadDescription</key><string>DNS over HTTPS</string>
<key>PayloadIdentifier</key><string>${o.id}</string>
<key>PayloadType</key><string>Configuration</string>
<key>PayloadScope</key><string>System</string>
<key>PayloadUUID</key><string>${o.uuid2}</string>
<key>PayloadVersion</key><integer>1</integer>
</dict></plist>
`;
};

// update-profile.sh:30-36 — data/profiles/<usr>-<prof>.uuid holds two
// uuid lines; missing or empty ([ ! -s ]) → (re)generate, else reuse
// lines 1-2 (sed -n 1p/2p parity).
export const profileUuids = (
  ctx: ServerContext,
  usr: string,
  prof: string,
): [string, string] => {
  mkdirSync(ctx.profileStateDir, { mode: 0o700, recursive: true });
  const state = join(ctx.profileStateDir, `${usr}-${prof}.uuid`);
  let size = 0;
  try {
    size = statSync(state).size;
  } catch {
    /* missing → regenerate like [ ! -s ] */
  }
  if (size === 0) {
    const uuids: [string, string] = [randomUUID(), randomUUID()];
    writeFileSync(state, `${uuids[0]}\n${uuids[1]}\n`, { mode: 0o600 });
    return uuids;
  }
  const lines = readFileSync(state, 'utf8').split('\n');
  return [lines[0] ?? '', lines[1] ?? ''];
};

// update-profile.sh:13-83 — everything after arg resolution: row lookup,
// field extraction, uuid state, render, openssl smime sign, install.
// Typed (core/commands split step 2): returns the cert enddate for the
// caller's 'certificate valid until: …' line, throws NxdError/ExecError.
export const updateProfile = async (
  ctx: ServerContext,
  usr: string,
  prof: string,
): Promise<{ enddate: string }> => {
  // update-profile.sh:2 — . config.env; export DOMAIN
  const domain = parseEnvFile(readIfExists(ctx.configEnv) ?? '').DOMAIN ?? '';
  const usersText = readIfExists(ctx.usersLua) ?? '';
  // update-profile.sh:17 — grep 'user="USR", profile="PROF"'
  const row = usersText
    .split('\n')
    .find((l) => l.includes(`user="${usr}", profile="${prof}"`));
  // update-profile.sh:18 — note: the message says "user <profile>"
  if (row === undefined) {
    throw new NxdError(
      'not-found',
      `user ${prof} not found in ${ctx.usersLua}`,
    );
  }
  // update-profile.sh:19-20 — grep -oP emits EVERY match joined by \n;
  // the value class needs no closing quote (runs to the next " or end
  // of line). Zero matches → the $(…) assignment fails and set -e exits
  // — the typed form reports the resurrected :21 diagnostic instead.
  const grepAll = (re: RegExp): string =>
    [...row.matchAll(re)].map((m) => m[1]).join('\n');
  const dohPath = grepAll(/path="\/([^"]+)/g);
  const dl = grepAll(/dl="([^"]+)/g);
  if (dohPath === '' || dl === '') {
    throw new NxdError('failed', `path or dl missing for ${usr}/${prof}`);
  }
  // update-profile.sh:22-23 — acct defaults to unknown (bash || true)
  const acct = luaField(row, 'acct') || 'unknown';
  const id = profileId(acct, usr, prof);
  const title = profileTitle(usr, acct, prof);
  const [uuid1, uuid2] = profileUuids(ctx, usr, prof);
  const xml = renderMobileconfig({
    dohPath,
    domain,
    id,
    prof,
    title,
    uuid1,
    uuid2,
  });
  // update-profile.sh:14 — the Caddy ACME cert pair
  const certDir = join(ctx.caddyAcmeDir, domain);
  const crt = join(certDir, `${domain}.crt`);
  const key = join(certDir, `${domain}.key`);
  // update-profile.sh:43-44 — mktemp -d + EXIT trap
  const tmp = mkdtempSync(join(tmpdir(), 'nxd-profile-'));
  try {
    const inFile = join(tmp, 'profile.mobileconfig');
    const outFile = join(tmp, 'signed.mobileconfig');
    writeFileSync(inFile, xml);
    // update-profile.sh:72-77 — openssl smime -sign … der
    await run(
      [
        bin.openssl,
        'smime',
        '-sign',
        '-nodetach',
        '-outform',
        'der',
        '-signer',
        crt,
        '-inkey',
        key,
        '-certfile',
        crt,
        '-in',
        inFile,
        '-out',
        outFile,
      ],
      { runner: ctx.runner },
    );
    // update-profile.sh:79-81 — install -d 755 + install -m 644
    const outdir = join(ctx.profileRoot, dl);
    await run(
      [bin.install, '-d', '-m', '755', '-o', 'root', '-g', 'root', outdir],
      { runner: ctx.runner },
    );
    await run(
      [
        bin.install,
        '-m',
        '644',
        '-o',
        'root',
        '-g',
        'root',
        outFile,
        join(outdir, 'nxd_doh.mobileconfig'),
      ],
      { runner: ctx.runner },
    );
  } finally {
    rmSync(tmp, { force: true, recursive: true });
  }
  // update-profile.sh:83 — the cert probe inside the second echo's $()
  // (fully failure-tolerant like bash; openssl's error goes through)
  const enddate = await certEnddate(ctx, crt, false);
  return { enddate };
};

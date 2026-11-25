// core/profiles/mobileconfig.ts — the iOS DoH .mobileconfig render + S/MIME sign +
// install (ports update-profile). First consumers are the S4d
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

import { certEnddate } from '../dnsdist/certs.ts';
import { dohUrl, MOBILECONFIG_FILE } from '../pure/doh.ts';
import { validDlPath, validProfileSni } from '../pure/validate.ts';
import { bin } from '../runtime/bin.ts';
import { parseEnvFile } from '../runtime/config.ts';
import { NxdError } from '../runtime/errors.ts';
import { run } from '../runtime/exec.ts';
import { readIfExists } from '../runtime/fsx.ts';
import { storeProfileRow } from '../users/users.ts';

// fi.nxd.dns.<acct>.<usr>.<prof>
export const profileId = (acct: string, usr: string, prof: string): string => {
  return `fi.nxd.dns.${acct}.${usr}.${prof}`;
};

// "nxd.fi – <Name> (<Recommended|Prof>)":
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

// the heredoc, byte-identical. ServerURL is
// the full DoH URL (https://<sni>/dns-query since roadmap 4f —
// the SNI is the credential). kids leaves the $FAILOVER line blank.
export const renderMobileconfig = (o: {
  dohUrl: string;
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
<key>ServerURL</key><string>${o.dohUrl}</string>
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

// data/profiles/<usr>-<prof>.uuid holds two
// uuid lines; missing, empty ([ ! -s ]) or malformed → (re)generate,
// else reuse lines 1-2 (sed -n 1p/2p parity). The lines land inside the
// signed profile verbatim, so a shape mismatch regenerates like an
// empty file rather than signing corrupt text (scan F3).
const UUID_LINE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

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
  if (size > 0) {
    const lines = readFileSync(state, 'utf8').split('\n');
    const u1 = lines[0] ?? '';
    const u2 = lines[1] ?? '';
    if (UUID_LINE.test(u1) && UUID_LINE.test(u2)) {
      return [u1, u2];
    }
  }
  const uuids: [string, string] = [randomUUID(), randomUUID()];
  writeFileSync(state, `${uuids[0]}\n${uuids[1]}\n`, { mode: 0o600 });
  return uuids;
};

// everything after arg resolution: row lookup
// field extraction, uuid state, render, openssl smime sign, install.
// Typed (core/commands split step 2): returns the cert enddate for the
// caller's 'certificate valid until: …' line, throws NxdError/ExecError.
export const updateProfile = async (
  ctx: ServerContext,
  usr: string,
  prof: string,
): Promise<{ enddate: string }> => {
  // . config.env; export DOMAIN
  const domain = parseEnvFile(readIfExists(ctx.configEnv) ?? '').DOMAIN ?? '';
  // the store's profile row (the bash grepped
  // the generated users.lua; 'profile not found' covers both a missing
  // profile and an unknown user like the other commands)
  const row = storeProfileRow(ctx, usr, prof);
  if (row === null) {
    throw new NxdError('not-found', `profile not found: ${usr}/${prof}`);
  }
  // dl= is the verbatim field; since roadmap
  // 4f the DoH URL is built from sni= (the credential — path= was a
  // vestige then, the column is gone since P7).
  const dl = row.dl;
  if (row.sni === '' || dl === '') {
    throw new NxdError('failed', `sni or dl missing for ${usr}/${prof}`);
  }
  // dl steers join(ctx.profileRoot, dl) below and sni lands unescaped
  // in the signed XML — a corrupt store row fails loudly either way
  if (!validDlPath(dl)) {
    throw new NxdError('invalid', `bad dl for ${usr}/${prof}`);
  }
  if (!validProfileSni(row.sni)) {
    throw new NxdError('invalid', `bad sni for ${usr}/${prof}`);
  }
  // acct defaults to unknown (bash || true)
  const acct = row.acct || 'unknown';
  const id = profileId(acct, usr, prof);
  const title = profileTitle(usr, acct, prof);
  const [uuid1, uuid2] = profileUuids(ctx, usr, prof);
  const xml = renderMobileconfig({
    dohUrl: dohUrl(row.sni),
    id,
    prof,
    title,
    uuid1,
    uuid2,
  });
  // the Caddy ACME cert pair
  const certDir = join(ctx.caddyAcmeDir, domain);
  const crt = join(certDir, `${domain}.crt`);
  const key = join(certDir, `${domain}.key`);
  // mktemp -d + EXIT trap
  const tmp = mkdtempSync(join(tmpdir(), 'nxd-profile-'));
  try {
    const inFile = join(tmp, 'profile.mobileconfig');
    const outFile = join(tmp, 'signed.mobileconfig');
    writeFileSync(inFile, xml);
    // openssl smime -sign … der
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
    // install -d 755 + install -m 644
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
        join(outdir, MOBILECONFIG_FILE),
      ],
      { runner: ctx.runner },
    );
  } finally {
    rmSync(tmp, { force: true, recursive: true });
  }
  // the cert probe inside the second echo's $()
  // (fully failure-tolerant like bash)
  const enddate = certEnddate(crt);
  return { enddate };
};

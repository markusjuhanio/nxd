// core/profiles/mobileconfig.ts — the iOS DoH .mobileconfig render +
// S/MIME sign + install.
import { randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { certEnddate } from '../dnsdist/certs.ts';
import { buildDohUrl, MOBILECONFIG_FILE_NAME } from '../pure/doh.ts';
import { profileKey } from '../pure/format.ts';
import { isValidDownloadPath, isValidProfileSni } from '../pure/validate.ts';
import { programPaths } from '../runtime/bin.ts';
import { parseEnvironmentFile } from '../runtime/config.ts';
import { NxdError } from '../runtime/errors.ts';
import { run } from '../runtime/exec.ts';
import { readIfExists } from '../runtime/fsx.ts';
import { storeProfileRow } from '../users/users.ts';

// fi.nxd.dns.<acct>.<usr>.<prof>
export const profileId = (acct: string, usr: string, prof: string): string => {
  return `fi.nxd.dns.${acct}.${usr}.${prof}`;
};

// "nxd.fi – <Name> (<Recommended|Prof>)": uppercases the first char,
// 'default' displays as Recommended.
export const profileTitle = (usr: string, prof: string): string => {
  const cap = (s: string) => (s === '' ? s : s[0].toUpperCase() + s.slice(1));
  const kind = prof === 'default' ? 'Recommended' : cap(prof);
  return `nxd.fi – ${cap(usr)} (${kind})`;
};

// the profile XML. ServerURL is the full DoH URL
// (https://<sni>/dns-query — the SNI is the credential). kids leaves
// the failover line blank.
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

// data/profiles/<acct>-<usr>-<prof>.uuid holds two uuid lines; missing,
// empty or malformed → (re)generate, else reuse lines 1-2. The lines
// land inside the signed profile verbatim, so a shape mismatch
// regenerates like an empty file rather than signing corrupt text.
// The pre-split name was <acct>_<usr>-<prof>.uuid — it is renamed on
// first read so an existing install keeps its uuids.
const UUID_LINE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const profileUuids = (
  ctx: ServerContext,
  acct: string,
  usr: string,
  prof: string,
): [string, string] => {
  mkdirSync(ctx.profileStateDir, { mode: 0o700, recursive: true });
  const state = join(ctx.profileStateDir, `${acct}-${usr}-${prof}.uuid`);

  // one-time rename of the legacy '<acct>_<usr>-<prof>.uuid' name —
  // only the canonical composite maps, anything else is ignored
  const legacy = join(ctx.profileStateDir, `${acct}_${usr}-${prof}.uuid`);
  if (!existsSync(state) && existsSync(legacy)) {
    try {
      renameSync(legacy, state);
    } catch {
      /* a failed rename falls through to regenerate */
    }
  }

  let size = 0;
  try {
    size = statSync(state).size;
  } catch {
    /* missing → regenerate */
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
// Typed: returns the cert enddate for the caller's 'certificate valid
// until: …' line, throws NxdError/ExecError.
export const updateProfile = async (
  ctx: ServerContext,
  acct: string,
  usr: string,
  prof: string,
): Promise<{ enddate: string }> => {
  // DOMAIN from config.env
  const domain =
    parseEnvironmentFile(readIfExists(ctx.configEnv) ?? '').DOMAIN ?? '';

  // the store's profile row; 'profile not found' covers both a
  // missing profile and an unknown user like the other commands
  const row = storeProfileRow(ctx, acct, usr, prof);
  if (row === null) {
    throw new NxdError(
      'not-found',
      `profile not found: ${profileKey(acct, usr, prof)}`,
    );
  }

  // dl= is the verbatim field; the DoH URL is built from sni=
  // (the credential).
  const dl = row.dl;
  if (row.sni === '' || dl === '') {
    throw new NxdError(
      'failed',
      `sni or dl missing for ${profileKey(acct, usr, prof)}`,
    );
  }

  // dl joins the install path below and sni lands unescaped in the
  // signed XML — a corrupt store row must fail here, not later
  if (!isValidDownloadPath(dl)) {
    throw new NxdError('invalid', `bad dl for ${profileKey(acct, usr, prof)}`);
  }
  if (!isValidProfileSni(row.sni)) {
    throw new NxdError('invalid', `bad sni for ${profileKey(acct, usr, prof)}`);
  }

  // acct defaults to unknown
  const acctName = row.acct || 'unknown';
  const id = profileId(acctName, usr, prof);
  const title = profileTitle(usr, prof);
  const [uuid1, uuid2] = profileUuids(ctx, acctName, usr, prof);
  const xml = renderMobileconfig({
    dohUrl: buildDohUrl(row.sni),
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

  // temp workdir, removed on every exit path
  const tmp = mkdtempSync(join(tmpdir(), 'nxd-profile-'));

  try {
    const inFile = join(tmp, 'profile.mobileconfig');
    const outFile = join(tmp, 'signed.mobileconfig');
    writeFileSync(inFile, xml);

    // openssl smime -sign … der
    await run(
      [
        programPaths.openssl,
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
      { runner: ctx.dependencies.runner },
    );

    // install -d 755 + install -m 644
    const outdir = join(ctx.profileRoot, dl);
    await run(
      [
        programPaths.install,
        '-d',
        '-m',
        '755',
        '-o',
        'root',
        '-g',
        'root',
        outdir,
      ],
      { runner: ctx.dependencies.runner },
    );
    await run(
      [
        programPaths.install,
        '-m',
        '644',
        '-o',
        'root',
        '-g',
        'root',
        outFile,
        join(outdir, MOBILECONFIG_FILE_NAME),
      ],
      { runner: ctx.dependencies.runner },
    );
  } finally {
    rmSync(tmp, { force: true, recursive: true });
  }

  // the cert enddate probe (fully failure-tolerant)
  const enddate = certEnddate(crt);

  return { enddate };
};

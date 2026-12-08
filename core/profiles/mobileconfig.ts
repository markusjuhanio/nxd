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

import { readCertificateEndDate } from '../dnsdist/certs.ts';
import { buildDohUrl, MOBILECONFIG_FILE_NAME } from '../pure/doh.ts';
import { profileKey } from '../pure/format.ts';
import { isValidDownloadPath, isValidProfileSni } from '../pure/validate.ts';
import { programPaths } from '../runtime/bin.ts';
import { parseEnvironmentFile } from '../runtime/config.ts';
import { NxdError } from '../runtime/errors.ts';
import { run } from '../runtime/exec.ts';
import { readIfExists } from '../runtime/fsx.ts';
import { readProfileRow } from '../users/users.ts';

// fi.nxd.dns.<account>.<user>.<profile>
export const buildProfileIdentifier = (
  account: string,
  user: string,
  profile: string,
): string => {
  return `fi.nxd.dns.${account}.${user}.${profile}`;
};

// "nxd.fi – <Name> (<Recommended|Prof>)": uppercases the first char,
// 'default' displays as Recommended.
export const formatProfileTitle = (user: string, profile: string): string => {
  const capitalize = (value: string) =>
    value === '' ? value : value[0].toUpperCase() + value.slice(1);
  const profileKind =
    profile === 'default' ? 'Recommended' : capitalize(profile);
  return `nxd.fi – ${capitalize(user)} (${profileKind})`;
};

// the profile XML. ServerURL is the full DoH URL
// (https://<sni>/dns-query — the SNI is the credential). kids leaves
// the failover line blank.
export const renderMobileconfig = ({
  configurationUuid,
  dohUrl,
  id,
  payloadUuid,
  profile,
  title,
}: {
  configurationUuid: string;
  dohUrl: string;
  id: string;
  payloadUuid: string;
  profile: string;
  title: string;
}): string => {
  const failover = profile === 'kids' ? '' : '<key>AllowFailover</key><true/>';
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>PayloadContent</key><array><dict>
<key>DNSSettings</key><dict>
<key>DNSProtocol</key><string>HTTPS</string>
<key>ServerURL</key><string>${dohUrl}</string>
${failover}
</dict>
<key>PayloadDisplayName</key><string>${title}</string>
<key>PayloadIdentifier</key><string>${id}.doh</string>
<key>PayloadType</key><string>com.apple.dnsSettings.managed</string>
<key>PayloadUUID</key><string>${payloadUuid}</string>
<key>PayloadVersion</key><integer>1</integer>
</dict></array>
<key>PayloadDisplayName</key><string>${title}</string>
<key>PayloadDescription</key><string>DNS over HTTPS</string>
<key>PayloadIdentifier</key><string>${id}</string>
<key>PayloadType</key><string>Configuration</string>
<key>PayloadScope</key><string>System</string>
<key>PayloadUUID</key><string>${configurationUuid}</string>
<key>PayloadVersion</key><integer>1</integer>
</dict></plist>
`;
};

// data/profiles/<account>-<user>-<profile>.uuid holds two uuid lines; missing,
// empty or malformed → (re)generate, else reuse lines 1-2. The lines
// land inside the signed profile verbatim, so a shape mismatch
// regenerates like an empty file rather than signing corrupt text.
// The pre-split name was <account>_<user>-<profile>.uuid — it is renamed on
// first read so an existing install keeps its uuids.
const UUID_LINE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const readOrCreateProfileUuids = (
  ctx: ServerContext,
  account: string,
  user: string,
  profile: string,
): [string, string] => {
  mkdirSync(ctx.profileStateDir, { mode: 0o700, recursive: true });
  const state = join(ctx.profileStateDir, `${account}-${user}-${profile}.uuid`);

  // one-time rename of the legacy '<account>_<user>-<profile>.uuid' name —
  // only the canonical composite maps, anything else is ignored
  const legacy = join(
    ctx.profileStateDir,
    `${account}_${user}-${profile}.uuid`,
  );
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
    const firstUuid = lines[0] ?? '';
    const secondUuid = lines[1] ?? '';
    if (UUID_LINE.test(firstUuid) && UUID_LINE.test(secondUuid)) {
      return [firstUuid, secondUuid];
    }
  }

  const generatedUuids: [string, string] = [randomUUID(), randomUUID()];
  writeFileSync(state, `${generatedUuids[0]}\n${generatedUuids[1]}\n`, {
    mode: 0o600,
  });

  return generatedUuids;
};

// everything after arg resolution: row lookup
// field extraction, uuid state, render, openssl smime sign, install.
// Typed: returns the certificate end date for the caller's
// 'certificate valid until: …' line, throws NxdError/ExecError.
export const updateProfile = async (
  ctx: ServerContext,
  account: string,
  user: string,
  profile: string,
): Promise<{ certificateEndDate: string }> => {
  // DOMAIN from config.env
  const domain =
    parseEnvironmentFile(readIfExists(ctx.configEnv) ?? '').DOMAIN ?? '';

  // the store's profile row; 'profile not found' covers both a
  // missing profile and an unknown user like the other commands
  const row = readProfileRow(ctx, account, user, profile);
  if (row === null) {
    throw new NxdError(
      'not-found',
      `profile not found: ${profileKey(account, user, profile)}`,
    );
  }

  // dl= is the verbatim field; the DoH URL is built from sni=
  // (the credential).
  const downloadPath = row.dl;
  if (row.sni === '' || downloadPath === '') {
    throw new NxdError(
      'failed',
      `sni or dl missing for ${profileKey(account, user, profile)}`,
    );
  }

  // dl joins the install path below and sni lands unescaped in the
  // signed XML — a corrupt store row must fail here, not later
  if (!isValidDownloadPath(downloadPath)) {
    throw new NxdError(
      'invalid',
      `bad dl for ${profileKey(account, user, profile)}`,
    );
  }
  if (!isValidProfileSni(row.sni)) {
    throw new NxdError(
      'invalid',
      `bad sni for ${profileKey(account, user, profile)}`,
    );
  }

  // row.acct defaults to unknown
  const accountName = row.acct || 'unknown';
  const id = buildProfileIdentifier(accountName, user, profile);
  const title = formatProfileTitle(user, profile);
  const [payloadUuid, configurationUuid] = readOrCreateProfileUuids(
    ctx,
    accountName,
    user,
    profile,
  );
  const xml = renderMobileconfig({
    configurationUuid,
    dohUrl: buildDohUrl(row.sni),
    id,
    payloadUuid,
    profile,
    title,
  });

  // the Caddy ACME cert pair
  const certDir = join(ctx.caddyAcmeDir, domain);
  const certPath = join(certDir, `${domain}.crt`);
  const keyPath = join(certDir, `${domain}.key`);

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
        certPath,
        '-inkey',
        keyPath,
        '-certfile',
        certPath,
        '-in',
        inFile,
        '-out',
        outFile,
      ],
      { runner: ctx.dependencies.runner },
    );

    // install -d 755 + install -m 644
    const outputDir = join(ctx.profileRoot, downloadPath);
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
        outputDir,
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
        join(outputDir, MOBILECONFIG_FILE_NAME),
      ],
      { runner: ctx.dependencies.runner },
    );
  } finally {
    rmSync(tmp, { force: true, recursive: true });
  }

  // the certificate end date probe (fully failure-tolerant)
  const certificateEndDate = readCertificateEndDate(certPath);

  return { certificateEndDate };
};

// versioned bundle publishing: every store write rebuilds users.cdb,
// every non-empty lists-update rebuilds blocklist.cdb, and
// bundle-build rebuilds both — all three funnel through publishBundle,
// which lands a new <bundleDir>/v<n>/ atomically: files install into a
// staging dir, each .cdb is verified by reading it back (structure,
// record count, sampled keys), MANIFEST lists the sha256s, the staging
// dir renames to v<n>, and `current` flips via a temp symlink rename.
// unchanged inputs produce no version; unchanged siblings ride along
// as hard links; only the newest three versions are kept. readers open
// the live files through openCurrentCdb.
import { createHash, randomBytes } from 'node:crypto';
import {
  existsSync,
  linkSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';
import type { CdbImage } from './read.ts';
import type { CdbEntry } from './write.ts';

import { installDnsdistOwnedFile } from '../dnsdist/dnsdist.ts';
import { programPaths } from '../runtime/bin.ts';
import { NxdError } from '../runtime/errors.ts';
import { run } from '../runtime/exec.ts';
import { withFileLock } from '../runtime/fsx.ts';
import { iterateCdbRecords, lookupCdbValue, parseCdbImage } from './read.ts';

export interface BundleFile {
  name: string;
  path: string;
}

// what the new version's copy of <name> must satisfy after install:
// the record count and a few full key→value round-trips
export interface BundleProbe {
  name: string;
  records: number;
  samples: CdbEntry[];
}

export interface BundleResult {
  status: 'published' | 'unchanged';
  version: number;
}

const CURRENT = 'current';
const KEEP_VERSIONS = 3;
const MANIFEST = 'MANIFEST';

const computeFileSha256 = (path: string): string => {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
};

interface ManifestFile {
  name: string;
  sha: string;
}

// `version <n>` on line 1, then `<sha>  <name>` lines in sha256sum format,
// so everything after line 1 can be verified as checksums directly.
const readManifest = (
  bundleDir: string,
): { files: ManifestFile[]; version: number } | null => {
  let text: string;
  try {
    text = readFileSync(join(bundleDir, CURRENT, MANIFEST), 'utf8');
  } catch {
    return null;
  }
  const lines = text.split('\n');
  const versionMatch = /^version (\d+)$/.exec(lines[0] ?? '');
  if (versionMatch === null) {
    return null;
  }
  const files: ManifestFile[] = [];
  for (const manifestLine of lines.slice(1)) {
    if (manifestLine === '') {
      continue;
    }
    const fileMatch = /^([0-9a-f]{64}) {2}([\w.-]+)$/.exec(manifestLine);
    if (fileMatch === null) {
      return null;
    }
    files.push({ name: fileMatch[2], sha: fileMatch[1] });
  }
  return { files, version: Number(versionMatch[1]) };
};

const installBundleDirectory = async (
  context: ServerContext,
  directoryPath: string,
): Promise<void> => {
  await run(
    [
      programPaths.install,
      '-d',
      '-m',
      '750',
      '-o',
      'root',
      '-g',
      '_dnsdist',
      directoryPath,
    ],
    { runner: context.dependencies.runner },
  );
};

export const publishBundle = async (
  context: ServerContext,
  files: BundleFile[],
  probes: BundleProbe[],
): Promise<BundleResult> => {
  // create the bundle root only when it is missing. an unchanged publish
  // still hashes every supplied file, but creates no staging directory
  // and no new version.
  if (!existsSync(context.bundleDir)) {
    await installBundleDirectory(context, context.bundleDir);
  }
  // one publisher at a time: without the lock, the .build-* sweep below
  // could delete another publish's staging directory while it is in use
  return await withFileLock(
    context,
    join(context.bundleDir, '.publish.lock'),
    { busy: 'bundle publish is busy, try again', waitMs: 180_000 },
    async () => await publishBundleLocked(context, files, probes),
  );
};

const stageBundleMembers = async (
  context: ServerContext,
  staging: string,
  memberNames: readonly string[],
  byName: ReadonlyMap<string, BundleFile & { sha: string }>,
): Promise<void> => {
  for (const name of memberNames) {
    const destinationPath = join(staging, name);
    const suppliedFile = byName.get(name);
    if (suppliedFile !== undefined) {
      await installDnsdistOwnedFile(
        context,
        suppliedFile.path,
        destinationPath,
      );
      unlinkSync(suppliedFile.path); // the caller's build copy is consumed
    } else {
      linkSync(join(context.bundleDir, CURRENT, name), destinationPath);
    }
  }
};

const verifyCdbProbe = (
  cdb: CdbImage,
  name: string,
  probe: BundleProbe,
): void => {
  const recordCount = iterateCdbRecords(cdb).reduce((count) => count + 1, 0);
  if (recordCount !== probe.records) {
    throw new NxdError(
      'failed',
      `bundle verify failed: ${name} has ${recordCount} records, expected ${probe.records}`,
    );
  }
  for (const sample of probe.samples) {
    const got = lookupCdbValue(cdb, sample.key);
    if (got === null || !got.equals(sample.value)) {
      throw new NxdError(
        'failed',
        `bundle verify failed: ${name} sample mismatch`,
      );
    }
  }
};

const verifyStagedCdbs = (
  staging: string,
  names: ReadonlySet<string>,
  probes: readonly BundleProbe[],
): void => {
  const probeByName = new Map(probes.map((probe) => [probe.name, probe]));
  for (const name of names) {
    if (!name.endsWith('.cdb')) {
      continue;
    }
    const cdb = parseCdbImage(readFileSync(join(staging, name)));
    const probe = probeByName.get(name);
    if (probe !== undefined) {
      verifyCdbProbe(cdb, name, probe);
    }
  }
};

const pruneOldVersions = (bundleDir: string): void => {
  // keep the newest three — current always points at the newest, so
  // the live version is never pruned
  const versions: number[] = [];
  for (const entryName of readdirSync(bundleDir)) {
    const versionMatch = /^v(\d+)$/.exec(entryName);
    if (versionMatch !== null) {
      versions.push(Number(versionMatch[1]));
    }
  }
  versions.sort((leftVersion, rightVersion) => rightVersion - leftVersion);
  for (const versionNumber of versions.slice(KEEP_VERSIONS)) {
    rmSync(join(bundleDir, `v${versionNumber}`), {
      force: true,
      recursive: true,
    });
  }
};

const publishBundleLocked = async (
  context: ServerContext,
  files: BundleFile[],
  probes: BundleProbe[],
): Promise<BundleResult> => {
  // remove crash leftovers from a previous publish. this is safe under
  // the lock: only a live `current` matters. `.build-*` holds staged
  // files, `.manifest-*` the written manifest, and `.current-*` the
  // temporary symlink.
  for (const entryName of readdirSync(context.bundleDir)) {
    if (
      entryName.startsWith('.build-') ||
      entryName.startsWith('.manifest-') ||
      entryName.startsWith('.current-')
    ) {
      rmSync(join(context.bundleDir, entryName), {
        force: true,
        recursive: true,
      });
    }
  }

  // unchanged inputs publish nothing — compare every supplied sha
  const current = readManifest(context.bundleDir);
  const supplied = files.map((file) => ({
    ...file,
    sha: computeFileSha256(file.path),
  }));
  const byName = new Map(supplied.map((file) => [file.name, file]));
  if (
    current !== null &&
    supplied.every((suppliedFile) =>
      current.files.some(
        (currentFile) =>
          currentFile.name === suppliedFile.name &&
          currentFile.sha === suppliedFile.sha,
      ),
    )
  ) {
    return { status: 'unchanged', version: current.version };
  }
  // next version: above both the live one and every v<n> on disk, so a
  // manually moved `current` can never reuse a number
  let version = (current?.version ?? 0) + 1;
  for (const entryName of readdirSync(context.bundleDir)) {
    const versionMatch = /^v(\d+)$/.exec(entryName);
    if (versionMatch !== null && Number(versionMatch[1]) >= version) {
      version = Number(versionMatch[1]) + 1;
    }
  }
  // the version's file set is the supplied names plus the names current
  // already has: a users.cdb-only refresh hard-links blocklist.cdb into
  // the new version.
  const names = new Set<string>([
    ...(current?.files.map((file) => file.name) ?? []),
    ...supplied.map((file) => file.name),
  ]);
  const memberNames = [...names].sort();

  const randomSuffix = randomBytes(6).toString('hex');
  const staging = join(context.bundleDir, `.build-${randomSuffix}`);
  const temporaryManifestPath = join(
    context.bundleDir,
    `.manifest-${randomSuffix}`,
  );
  const temporaryCurrentLinkPath = join(
    context.bundleDir,
    `.current-${randomSuffix}`,
  );
  const versionDir = `v${version}`;
  const versionPath = join(context.bundleDir, versionDir);
  try {
    await installBundleDirectory(context, staging);
    await stageBundleMembers(context, staging, memberNames, byName);

    // read every member's sha from the staged copy. even a carried-over
    // file is hashed again; the old MANIFEST's checksum is not trusted.
    const manifestFiles: ManifestFile[] = memberNames.map((name) => ({
      name,
      sha: computeFileSha256(join(staging, name)),
    }));
    // verify before writing MANIFEST: read every .cdb back. a probed file
    // must also match its record count and the sampled keys. a carried-over
    // file was verified when it was installed, so only its structure is
    // checked here.
    verifyStagedCdbs(staging, names, probes);
    writeFileSync(
      temporaryManifestPath,
      `version ${version}\n` +
        manifestFiles.map((file) => `${file.sha}  ${file.name}`).join('\n') +
        '\n',
      { mode: 0o644 },
    );

    await installDnsdistOwnedFile(
      context,
      temporaryManifestPath,
      join(staging, MANIFEST),
    );
    unlinkSync(temporaryManifestPath);

    // publish: staging becomes v<n>, then `current` flips to it
    renameSync(staging, versionPath);
    symlinkSync(versionDir, temporaryCurrentLinkPath);
    renameSync(temporaryCurrentLinkPath, join(context.bundleDir, CURRENT));

    pruneOldVersions(context.bundleDir);
  } catch (error) {
    rmSync(staging, { force: true, recursive: true });
    rmSync(versionPath, { force: true, recursive: true });
    rmSync(temporaryManifestPath, { force: true });
    rmSync(temporaryCurrentLinkPath, { force: true });
    throw error;
  }
  return { status: 'published', version };
};

// the read side: open the live <name> under `current` for the
// why/inspect commands and the dnsdist lookups. a missing file or a
// dangling `current` is 'not-found' — the bundle was never published or
// was removed; a corrupt image still throws parseCdbImage's 'invalid'.
export const openCurrentCdb = (
  context: ServerContext,
  name: string,
): CdbImage => {
  const path = join(context.bundleDir, CURRENT, name);
  let image: Buffer;
  try {
    image = readFileSync(path);
  } catch {
    throw new NxdError('not-found', `bundle file missing: ${path}`);
  }
  return parseCdbImage(image);
};

// the live bundle's version for reports (check's Bundle row): null
// when no MANIFEST exists — files may still have been copied there
// by hand.
export const readCurrentBundleVersion = (
  context: ServerContext,
): number | null => {
  return readManifest(context.bundleDir)?.version ?? null;
};

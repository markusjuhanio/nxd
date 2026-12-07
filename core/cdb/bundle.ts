// Versioned bundle publishing: every store write rebuilds users.cdb,
// every non-empty lists-update rebuilds blocklist.cdb, and the
// bundle-build command rebuilds both — all three funnel through
// publishBundle, which lands a new <bundleDir>/v<n>/ atomically: files
// install into a staging dir, each .cdb is verified by reading it back
// (structure, record count, sampled keys), MANIFEST lists the sha256s,
// the staging dir renames to v<n>, and `current` flips via a temp
// symlink rename. Unchanged inputs produce no version; a changed file
// takes the unchanged siblings with it as hard links; only the newest
// three versions are kept. Readers open the live files through
// currentCdb.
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

import { programPaths } from '../runtime/bin.ts';
import { NxdError } from '../runtime/errors.ts';
import { run } from '../runtime/exec.ts';
import { withFileLock } from '../runtime/fsx.ts';
import { cdbLookup, cdbRecords, openCdb } from './read.ts';

// a freshly built file to install into the version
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

const sha256 = (path: string): string =>
  createHash('sha256').update(readFileSync(path)).digest('hex');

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
  const m = /^version (\d+)$/.exec(lines[0] ?? '');
  if (m === null) {
    return null;
  }
  const files: ManifestFile[] = [];
  for (const line of lines.slice(1)) {
    if (line === '') {
      continue;
    }
    const fm = /^([0-9a-f]{64}) {2}([\w.-]+)$/.exec(line);
    if (fm === null) {
      return null;
    }
    files.push({ name: fm[2], sha: fm[1] });
  }
  return { files, version: Number(m[1]) };
};

const install = async (ctx: ServerContext, argv: string[]): Promise<void> => {
  await run([programPaths.install, ...argv], {
    runner: ctx.dependencies.runner,
  });
};

export const publishBundle = async (
  ctx: ServerContext,
  files: BundleFile[],
  probes: BundleProbe[],
): Promise<BundleResult> => {
  // Create the bundle root only when it is missing. An unchanged publish
  // still hashes every supplied file, but creates no staging directory
  // and no new version.
  if (!existsSync(ctx.bundleDir)) {
    await install(ctx, [
      '-d',
      '-m',
      '750',
      '-o',
      'root',
      '-g',
      '_dnsdist',
      ctx.bundleDir,
    ]);
  }
  // one publisher at a time: without the lock, the .build-* sweep below
  // could delete another publish's staging directory while it is in use
  return await withFileLock(
    ctx,
    join(ctx.bundleDir, '.publish.lock'),
    { busy: 'bundle publish is busy, try again', waitMs: 180_000 },
    async () => await publishBundleLocked(ctx, files, probes),
  );
};

const publishBundleLocked = async (
  ctx: ServerContext,
  files: BundleFile[],
  probes: BundleProbe[],
): Promise<BundleResult> => {
  // Remove crash leftovers from a previous publish. This is safe under
  // the lock: only a live `current` matters. `.build-*` holds staged
  // files, `.manifest-*` the written manifest, and `.current-*` the
  // temporary symlink.
  for (const n of readdirSync(ctx.bundleDir)) {
    if (
      n.startsWith('.build-') ||
      n.startsWith('.manifest-') ||
      n.startsWith('.current-')
    ) {
      rmSync(join(ctx.bundleDir, n), { force: true, recursive: true });
    }
  }

  // unchanged inputs publish nothing — compare every supplied sha
  const current = readManifest(ctx.bundleDir);
  const supplied = files.map((f) => ({ ...f, sha: sha256(f.path) }));
  const byName = new Map(supplied.map((f) => [f.name, f]));
  if (
    current !== null &&
    supplied.every((s) =>
      current.files.some((c) => c.name === s.name && c.sha === s.sha),
    )
  ) {
    return { status: 'unchanged', version: current.version };
  }
  // next version: above both the live one and every v<n> on disk, so a
  // manually moved `current` can never reuse a number
  let version = (current?.version ?? 0) + 1;
  for (const n of readdirSync(ctx.bundleDir)) {
    const m = /^v(\d+)$/.exec(n);
    if (m !== null && Number(m[1]) >= version) {
      version = Number(m[1]) + 1;
    }
  }
  // The version's file set is the supplied names plus the names current
  // already has: a users.cdb-only refresh hard-links blocklist.cdb into
  // the new version.
  const names = new Set<string>([
    ...(current?.files.map((f) => f.name) ?? []),
    ...supplied.map((f) => f.name),
  ]);

  const rand = randomBytes(6).toString('hex');
  const staging = join(ctx.bundleDir, `.build-${rand}`);
  const tmpManifest = join(ctx.bundleDir, `.manifest-${rand}`);
  const tmpLink = join(ctx.bundleDir, `.current-${rand}`);
  const versionDir = `v${version}`;
  const versionPath = join(ctx.bundleDir, versionDir);
  try {
    await install(ctx, [
      '-d',
      '-m',
      '750',
      '-o',
      'root',
      '-g',
      '_dnsdist',
      staging,
    ]);

    // install each file: copy supplied files and hard-link the rest
    for (const name of [...names].sort()) {
      const dst = join(staging, name);
      const s = byName.get(name);
      if (s !== undefined) {
        await install(ctx, [
          '-m',
          '640',
          '-o',
          'root',
          '-g',
          '_dnsdist',
          s.path,
          dst,
        ]);
        unlinkSync(s.path); // the caller's build copy is consumed
      } else {
        linkSync(join(ctx.bundleDir, CURRENT, name), dst);
      }
    }
    // Read every member's sha from the staged copy. Even a carried-over
    // file is hashed again; the old MANIFEST's checksum is not trusted.
    const manifestFiles: ManifestFile[] = [...names]
      .sort()
      .map((name) => ({ name, sha: sha256(join(staging, name)) }));
    // Verify before writing MANIFEST: read every .cdb back. A probed file
    // must also match its record count and the sampled keys. A carried-over
    // file was verified when it was installed, so only its structure is
    // checked here.
    const probeByName = new Map(probes.map((p) => [p.name, p]));
    for (const name of names) {
      if (!name.endsWith('.cdb')) {
        continue;
      }
      const cdb = openCdb(readFileSync(join(staging, name)));
      const probe = probeByName.get(name);
      if (probe === undefined) {
        continue;
      }
      const it = cdbRecords(cdb);
      let step = it.next();
      while (!step.done) {
        step = it.next();
      }

      if (step.value !== probe.records) {
        throw new NxdError(
          'failed',
          `bundle verify failed: ${name} has ${step.value} records, expected ${probe.records}`,
        );
      }
      for (const s of probe.samples) {
        const got = cdbLookup(cdb, s.key);
        if (got === null || !got.equals(s.value)) {
          throw new NxdError(
            'failed',
            `bundle verify failed: ${name} sample mismatch`,
          );
        }
      }
    }
    writeFileSync(
      tmpManifest,
      `version ${version}\n` +
        manifestFiles.map((f) => `${f.sha}  ${f.name}`).join('\n') +
        '\n',
      { mode: 0o644 },
    );

    await install(ctx, [
      '-m',
      '640',
      '-o',
      'root',
      '-g',
      '_dnsdist',
      tmpManifest,
      join(staging, MANIFEST),
    ]);
    unlinkSync(tmpManifest);

    // publish: staging becomes v<n>, then `current` flips to it
    renameSync(staging, versionPath);
    symlinkSync(versionDir, tmpLink);
    renameSync(tmpLink, join(ctx.bundleDir, CURRENT));

    // keep the newest three — current always points at the newest, so
    // the live version is never pruned
    const versions = readdirSync(ctx.bundleDir)
      .map((n) => /^v(\d+)$/.exec(n))
      .filter((m): m is RegExpExecArray => m !== null)
      .map((m) => Number(m[1]))
      .sort((a, b) => b - a);
    for (const v of versions.slice(KEEP_VERSIONS)) {
      rmSync(join(ctx.bundleDir, `v${v}`), { force: true, recursive: true });
    }
  } catch (err) {
    rmSync(staging, { force: true, recursive: true });
    rmSync(versionPath, { force: true, recursive: true });
    rmSync(tmpManifest, { force: true });
    rmSync(tmpLink, { force: true });
    throw err;
  }
  return { status: 'published', version };
};

// The read side: open the live <name> under `current` for the
// why/inspect commands and the dnsdist lookups. A missing file or a
// dangling `current` is 'not-found' — the bundle was never published or
// was removed; a corrupt image still throws openCdb's 'invalid'.
export const currentCdb = (ctx: ServerContext, name: string): CdbImage => {
  const path = join(ctx.bundleDir, CURRENT, name);
  let image: Buffer;
  try {
    image = readFileSync(path);
  } catch {
    throw new NxdError('not-found', `bundle file missing: ${path}`);
  }
  return openCdb(image);
};

// The live bundle's version for reports (check's Bundle row): null
// when no MANIFEST exists — files may still have been copied there
// by hand.
export const currentBundleVersion = (ctx: ServerContext): number | null =>
  readManifest(ctx.bundleDir)?.version ?? null;

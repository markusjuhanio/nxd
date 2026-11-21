// core/system/bundle-compare.ts — the pre-stage-C compare gate
// (roadmap 2b, "Compare script"): a deterministic sample of names
// from every lists row plus every own_domains name is asked twice —
// as <name> and as the nxdcmp.<name> subdomain probe that exposes
// exact-vs-"and below" matching — from Pi-hole directly (real digs to
// 127.0.0.1:53 carrying the profile's ECS address, the same request
// dnsdist sends in production) and from the live CDB bundle through
// core/cdb/decide.ts domainDecision, the code stage-C dnsdist runs.
// Every verdict disagreement, dig error, Pi-hole↔store mirror drift
// (via the import readers' own queries) and missing users.cdb record
// is reported; the command exits 1 on any of them. Read-only: the
// digs leave no query records (Pi-hole query logging is off,
// misc.privacylevel 3) and bypass dnsdist, so nxd stats stay
// untouched. Stage C removes this together with the Pi-hole code.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { DomainDecision } from '../cdb/decide.ts';
import type { OwnRule, UserRecord } from '../cdb/records.ts';
import type { ListImportResult } from '../pihole/lists-import.ts';
import type { OwnImportResult } from '../pihole/own-import.ts';
import type { ServerContext } from '../runtime/context.ts';
import type { RunResult } from '../runtime/exec.ts';
import type { ListCategory, ListRow, OwnDomainRow } from '../store/db.ts';

import { currentBundleVersion, currentCdb } from '../cdb/bundle.ts';
import { domainDecision, userRecordFor } from '../cdb/decide.ts';
import { parseListLine } from '../lists/blocklist.ts';
import { listFileName } from '../lists/sources.ts';
import { clientGroups } from '../pihole/db.ts';
import { readListsImport } from '../pihole/lists-import.ts';
import { readOwnImport } from '../pihole/own-import.ts';
import { ownDomainShown, parseEcsAddress } from '../pure/validate.ts';
import { bin } from '../runtime/bin.ts';
import { NxdError } from '../runtime/errors.ts';
import { ExecError, run } from '../runtime/exec.ts';
import {
  listListRows,
  listOwnDomainRows,
  listProfileRows,
  readStore,
} from '../store/db.ts';

export interface CompareListRow {
  category: ListCategory;
  found: number;
  missing: boolean;
  sampled: number;
  url: string;
}

export type CompareProfileStatus = 'compared' | 'missing-record' | 'refused';

export interface CompareProfileRow {
  ecs: string;
  groups: string;
  label: string;
  status: CompareProfileStatus;
}

export interface CompareDiff {
  cdb: 'allowed' | 'blocked';
  cdbDetail: string;
  pihole: 'allowed' | 'blocked';
  profile: string;
  qname: string;
}

export interface CompareError {
  detail: string;
  profile: string;
  qname: string;
}

export interface CompareDrift {
  examples: string[];
  lists: number;
  own: number;
  skipped: number;
  total: number;
}

export interface CompareResult {
  bundleVersion: number | null;
  counts: {
    allowed: number;
    blocked: number;
    differ: number;
    errors: number;
    listNames: number;
    missingRecords: number;
    names: number;
    ownNames: number;
    pairs: number;
    profiles: number;
    refused: number;
  };
  differs: CompareDiff[];
  drift: CompareDrift;
  errors: CompareError[];
  lists: CompareListRow[];
  profiles: CompareProfileRow[];
}

const DIG_TIMEOUT_MS = 10_000;
const DIG_IN_FLIGHT = 32;
const ERROR_EXAMPLES = 50;
const DRIFT_EXAMPLES = 50;

// Even stride: exactly min(cap, len) names spread over the list —
// deterministic for a given file and always includes the first name.
const strideSample = (names: string[], cap: number): string[] => {
  if (names.length <= cap) {
    return names;
  }
  const out: string[] = [];
  for (let i = 0; i < cap; i++) {
    out.push(names[Math.floor((i * names.length) / cap)] ?? '');
  }
  return out;
};

type DigVerdict = 'allowed' | 'blocked' | 'error';

interface DigAnswer {
  detail?: string;
  verdict: DigVerdict;
}

// dig's text answer → the Pi-hole verdict: blocked is the 0.0.0.0 A
// record Pi-hole's null-blocking returns (the same marker why.ts
// checks); a NOERROR/NXDOMAIN answer without it is allowed;
// FORMERR/SERVFAIL, a non-zero exit or no status line is an error,
// never a guess.
const classifyDig = (r: RunResult): DigAnswer => {
  if (r.code !== 0 || r.signal !== null) {
    return { detail: r.signal ?? `exit ${r.code}`, verdict: 'error' };
  }
  const status = /status: ([A-Z]+)/.exec(r.stdout)?.[1];
  if (status === undefined) {
    return { detail: 'no status', verdict: 'error' };
  }
  if (status !== 'NOERROR' && status !== 'NXDOMAIN') {
    return { detail: status, verdict: 'error' };
  }
  let inAnswer = false;
  for (const line of r.stdout.split('\n')) {
    if (line.startsWith(';; ANSWER SECTION:')) {
      inAnswer = true;
      continue;
    }
    if (line.startsWith(';;')) {
      inAnswer = false;
      continue;
    }
    if (!inAnswer) {
      continue;
    }
    const f = line.trim().split(/\s+/);
    if (f[3] === 'A' && f[4] === '0.0.0.0') {
      return { verdict: 'blocked' };
    }
  }
  return { verdict: 'allowed' };
};

const digOnce = async (
  ctx: ServerContext,
  ip: string,
  qname: string,
): Promise<DigAnswer> => {
  let r: RunResult;
  try {
    r = await run(
      [
        bin.dig,
        '@127.0.0.1',
        '-p',
        '53',
        `+subnet=${ip}/32`,
        '+noall',
        '+comments',
        '+answer',
        '+time=3',
        '+tries=1',
        qname,
        'A',
      ],
      {
        allowFail: true,
        runner: ctx.runner,
        stderr: 'ignore',
        timeoutMs: DIG_TIMEOUT_MS,
      },
    );
  } catch (err) {
    if (err instanceof ExecError) {
      return {
        detail: err.timedOut ? 'timeout' : 'dig failed',
        verdict: 'error',
      };
    }
    throw err;
  }
  return classifyDig(r);
};

// One probe before the mass run: a dead or wedged Pi-hole would turn
// every dig into a timeout — abort after the first instead.
const preflightDig = async (ctx: ServerContext, ip: string): Promise<void> => {
  const r = await digOnce(ctx, ip, 'example.com');
  if (r.verdict === 'error') {
    throw new NxdError(
      'failed',
      `pi-hole not answering on 127.0.0.1:53 (${r.detail})`,
    );
  }
};

const ruleShown = (r: OwnRule): string =>
  ownDomainShown(r.below ? 'regex' : 'exact', r.name);

// What made the CDB side decide — the own rules that fired and the
// categories that matched the profile (or the listed categories it
// does not filter).
const decisionDetail = (d: DomainDecision): string => {
  const parts: string[] = [];
  const allows = d.ownAllow.map(ruleShown);
  const denies = d.ownDeny.map(ruleShown);
  if (allows.length > 0) {
    parts.push(`allow ${allows.join(', ')}`);
  }
  if (denies.length > 0) {
    parts.push(`deny ${denies.join(', ')}`);
  }
  if (d.matchedCategories.length > 0) {
    parts.push(`cats ${d.matchedCategories.join(', ')}`);
  } else if (d.blockCategories.length > 0) {
    parts.push(`cats ${d.blockCategories.join(', ')} (not in profile)`);
  }
  return parts.length === 0 ? 'no match' : parts.join(', ');
};

// The own_domains identity the store and the import share — the
// UNIQUE key's five columns; comment is reason metadata, not part of
// the rule stage C enforces.
const ownKey = (r: {
  action: string;
  kind: string;
  level: string;
  name: string;
  target: string;
}): string => `${r.level} ${r.target} ${r.name} ${r.kind} ${r.action}`;

const driftReport = (
  listsImport: ListImportResult,
  ownImport: OwnImportResult,
  lists: ListRow[],
  own: OwnDomainRow[],
): CompareDrift => {
  const out = {
    examples: [] as string[],
    lists: 0,
    own: 0,
    skipped: 0,
  };
  const push = (line: string): void => {
    if (out.examples.length < DRIFT_EXAMPLES) {
      out.examples.push(line);
    }
  };
  const storeUrls = new Set(lists.map((r) => r.url));
  const importUrls = new Set(listsImport.rows.map((r) => r.url));
  for (const r of lists) {
    if (!importUrls.has(r.url)) {
      out.lists++;
      push(`drift lists store-only ${r.url}`);
    }
  }
  for (const r of listsImport.rows) {
    if (!storeUrls.has(r.url)) {
      out.lists++;
      push(`drift lists pihole-only ${r.url}`);
    }
  }
  for (const url of listsImport.notInCatalog) {
    out.lists++;
    push(`drift lists not-in-catalog ${url}`);
  }
  const storeOwn = new Set(own.map(ownKey));
  const importOwn = new Set(ownImport.rows.map(ownKey));
  for (const r of own) {
    if (!importOwn.has(ownKey(r))) {
      out.own++;
      push(`drift own store-only ${ownKey(r)}`);
    }
  }
  for (const r of ownImport.rows) {
    if (!storeOwn.has(ownKey(r))) {
      out.own++;
      push(`drift own pihole-only ${ownKey(r)}`);
    }
  }
  out.skipped = ownImport.skipped.noncanonical + ownImport.skipped.invalid;
  if (ownImport.skipped.noncanonical > 0) {
    push(`drift own noncanonical ${ownImport.skipped.noncanonical}`);
  }
  if (ownImport.skipped.invalid > 0) {
    push(`drift own invalid ${ownImport.skipped.invalid}`);
  }
  return { ...out, total: out.lists + out.own + out.skipped };
};

export const compareBundle = async (
  ctx: ServerContext,
  opts: { perList: number },
): Promise<CompareResult> => {
  if (!existsSync(ctx.dataDb)) {
    throw new NxdError('not-found', `data store missing: ${ctx.dataDb}`);
  }
  const store = readStore(ctx.dataDb, (db) => ({
    lists: listListRows(db),
    own: listOwnDomainRows(db),
    profiles: listProfileRows(db),
  }));
  if (store === null) {
    throw new NxdError('not-found', `data store missing: ${ctx.dataDb}`);
  }
  const usersCdb = currentCdb(ctx, 'users.cdb');
  const blockCdb = currentCdb(ctx, 'blocklist.cdb');
  // Read the version in the same instant as the compared files — a
  // publish mid-run flips `current` and must not relabel this run.
  const bundleVersion = currentBundleVersion(ctx);
  // Drift before the digs: a broken gravity.db aborts in seconds
  // instead of after minutes of lookups.
  const [listsImport, ownImport] = await Promise.all([
    readListsImport(ctx),
    readOwnImport(ctx),
  ]);
  const drift = driftReport(listsImport, ownImport, store.lists, store.own);

  // ---- the name set ----
  const listRows: CompareListRow[] = [];
  const listNames = new Set<string>();
  for (const row of store.lists) {
    const file = join(ctx.listsDir, listFileName(row.url));
    if (!existsSync(file)) {
      listRows.push({
        category: row.category,
        found: 0,
        missing: true,
        sampled: 0,
        url: row.url,
      });
      continue;
    }
    const found = new Set<string>();
    for (const raw of readFileSync(file, 'utf8').split('\n')) {
      const p = parseListLine(raw);
      if (p !== null && p !== undefined) {
        found.add(p.name);
      }
    }
    const sampled = strideSample([...found], opts.perList);
    for (const n of sampled) {
      listNames.add(n);
    }
    listRows.push({
      category: row.category,
      found: found.size,
      missing: false,
      sampled: sampled.length,
      url: row.url,
    });
  }
  const ownNames = new Set(store.own.map((r) => r.name));
  const names = new Set<string>([...listNames, ...ownNames]);
  const qnames: string[] = [];
  for (const n of names) {
    qnames.push(n, `nxdcmp.${n}`);
  }

  // ---- the profiles ----
  const profileRows: CompareProfileRow[] = [];
  const jobs: { ecs: string; label: string; rec: UserRecord }[] = [];
  let refused = 0;
  let missingRecords = 0;
  for (const row of store.profiles) {
    const label = `${row.user}/${row.profile}`;
    const ip = parseEcsAddress(row.ecs);
    if (ip === null || row.path === '' || row.sni === '') {
      refused++;
      profileRows.push({ ecs: '', groups: '', label, status: 'refused' });
      continue;
    }
    const rec = userRecordFor(usersCdb, row);
    if (rec === null) {
      missingRecords++;
      profileRows.push({
        ecs: '',
        groups: '',
        label,
        status: 'missing-record',
      });
      continue;
    }
    const groups = await clientGroups(ctx, ip, { strict: true });
    jobs.push({ ecs: ip, label, rec });
    profileRows.push({
      ecs: ip,
      groups: groups === '' ? 'no client' : groups,
      label,
      status: 'compared',
    });
  }

  // ---- the digs ----
  const counts = {
    allowed: 0,
    blocked: 0,
    differ: 0,
    errors: 0,
    pairs: 0,
  };
  const differs: CompareDiff[] = [];
  const errors: CompareError[] = [];
  if (jobs.length > 0) {
    await preflightDig(ctx, jobs[0].ecs);
    for (const job of jobs) {
      for (let base = 0; base < qnames.length; base += DIG_IN_FLIGHT) {
        const chunk = qnames.slice(base, base + DIG_IN_FLIGHT);
        await Promise.all(
          chunk.map(async (qname) => {
            const p = await digOnce(ctx, job.ecs, qname);
            counts.pairs++;
            if (p.verdict === 'error') {
              counts.errors++;
              if (errors.length < ERROR_EXAMPLES) {
                errors.push({
                  detail: p.detail ?? 'error',
                  profile: job.label,
                  qname,
                });
              }
              return;
            }
            const dec = domainDecision(job.rec, blockCdb, qname);
            const cdbBlocked = dec.blocked;
            if (p.verdict === 'blocked' && cdbBlocked) {
              counts.blocked++;
            } else if (p.verdict === 'allowed' && !cdbBlocked) {
              counts.allowed++;
            } else {
              counts.differ++;
              differs.push({
                cdb: cdbBlocked ? 'blocked' : 'allowed',
                cdbDetail: decisionDetail(dec),
                pihole: p.verdict,
                profile: job.label,
                qname,
              });
            }
          }),
        );
      }
    }
  }

  return {
    bundleVersion,
    counts: {
      allowed: counts.allowed,
      blocked: counts.blocked,
      differ: counts.differ,
      errors: counts.errors,
      listNames: listNames.size,
      missingRecords,
      names: names.size,
      ownNames: ownNames.size,
      pairs: counts.pairs,
      profiles: jobs.length,
      refused,
    },
    differs,
    drift,
    errors,
    lists: listRows,
    profiles: profileRows,
  };
};

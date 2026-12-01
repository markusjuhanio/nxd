// core/users/own-domains.ts — the own-domain rules: resolving a
// "<user> <profile>", "<user> all" or "@<account>" target, listing a
// level's rules and the write side. An own_domains row is the rule
// itself, and the publish path rebuilds users.cdb about a second
// after each write. Typed: resolveOwnTarget takes an OwnTargetSpec
// and throws NxdError, the write functions take the parsed domain.
import type { OwnDomain } from '../pure/validate.ts';
import type { ServerContext } from '../runtime/context.ts';

import { accountRow } from '../accounts/accounts.ts';
import { ownDomainShown, parseOwnDomain, validName } from '../pure/validate.ts';
import { NxdError } from '../runtime/errors.ts';
import { readStore } from '../store/db.ts';
import {
  countOwnDomainRows,
  deleteOwnDomainRows,
  insertOwnDomainRow,
  listOwnDomainRows,
} from '../store/entities.ts';
import { writeStore } from '../store/publish.ts';
import { requireStoreUser, storeProfileRow } from './users.ts';

export type OwnLevel = 'account' | 'profile' | 'user';

export interface OwnTarget {
  acct: string;
  label: string; // "@acct" | "user/profile" | "user (all profiles)"
  level: OwnLevel;
  prof: string;
  usr: string;
}

// The argument pair the domain commands resolve: an account id, or a
// user id plus a profile name or 'all'. Commands build it from argv;
// resolveOwnTarget checks the names and the existence.
export type OwnTargetSpec =
  { acct: string } | { profile: string; user: string };

// resolveOwnTarget throws NxdError — 'invalid' for a bad or ambiguous
// name, 'not-found' for an unknown account, user or profile. The
// argument-count usage checks stay in the commands.
export const resolveOwnTarget = (
  ctx: ServerContext,
  spec: OwnTargetSpec,
): OwnTarget => {
  const target: OwnTarget = {
    acct: '',
    label: '',
    level: 'user',
    prof: '',
    usr: '',
  };

  if ('acct' in spec) {
    const acct = spec.acct;
    if (!validName(acct)) {
      throw new NxdError('invalid', `invalid name: ${acct}`);
    }

    if (accountRow(ctx, acct) === null) {
      throw new NxdError('not-found', `unknown account: ${acct}`);
    }

    target.level = 'account';
    target.acct = acct;
    target.label = `@${acct}`;
    return target;
  }

  const usr = requireStoreUser(ctx, spec.user);
  const prof = spec.profile;

  if (prof === 'all') {
    target.level = 'user';
    target.label = `${usr} (all profiles)`;
  } else {
    if (!validName(prof)) {
      throw new NxdError('invalid', `invalid name: ${prof}`);
    }

    if (storeProfileRow(ctx, usr, prof) === null) {
      throw new NxdError('not-found', `profile not found: ${usr}/${prof}`);
    }

    target.level = 'profile';
    target.label = `${usr}/${prof}`;
  }

  target.usr = usr;
  target.prof = prof;
  return target;
};

// requireOwnDomain parses the domain argument every write command
// takes and throws 'invalid' when it does not parse.
export const requireOwnDomain = (raw: string): OwnDomain => {
  const d = parseOwnDomain(raw);
  if (d === null) {
    throw new NxdError('invalid', `invalid domain: ${raw}`);
  }
  return d;
};

// The (level, target) pair own_domains rows key on — all a function
// needs when it touches only rows, not the resolved label.
export interface OwnKey {
  level: OwnLevel;
  target: string;
}

// ownStoreKey — the own_domains (level, target) an OwnTarget maps to.
export const ownStoreKey = (t: OwnTarget): OwnKey => {
  switch (t.level) {
    case 'account':
      return { level: 'account', target: t.acct };
    case 'profile':
      return { level: 'profile', target: `${t.usr}/${t.prof}` };
    case 'user':
      return { level: 'user', target: t.usr };
  }
};

// listOwnDomains returns the level's allow/deny rows as
// "action domain" lines — a regex-kind row prints its stored bare
// name as "*.name". Sort order: allow before deny, regex before exact
// (the '(\.|^)name$' pattern text sorts before every bare name), then
// name. A missing store reads as an empty list.
export const listOwnDomains = (ctx: ServerContext, key: OwnKey): string[] => {
  const rows = (
    readStore(ctx.dataDb, (db) => listOwnDomainRows(db)) ?? []
  ).filter((r) => r.level === key.level && r.target === key.target);

  rows.sort(
    (a, b) =>
      a.action.localeCompare(b.action) ||
      (a.kind === 'regex' ? 0 : 1) - (b.kind === 'regex' ? 0 : 1) ||
      a.name.localeCompare(b.name),
  );

  return rows.map((r) => `${r.action} ${ownDomainShown(r.kind, r.name)}`);
};

// ---------- write side ----------

export type OwnAction = 'allow' | 'deny';

// How the cap counts: profile rules count both actions together, user
// and account rules count per action.
const OWN_MAX = 200;
const PER_ACTION: ReadonlySet<OwnLevel> = new Set(['account', 'user']);

// addOwnDomain runs the cap check and the insert in the same
// writeStore transaction — hitting the limit rolls back before audit
// or publish. The comment 'own' marks CLI-made rules; imported admin
// rules keep their own reason text.
export const addOwnDomain = async (
  ctx: ServerContext,
  t: OwnTarget,
  action: OwnAction,
  dom: OwnDomain,
): Promise<boolean> => {
  const key = ownStoreKey(t);
  const shown = ownDomainShown(dom.kind, dom.name);

  return writeStore(
    ctx,
    (db) => {
      const n = countOwnDomainRows(
        db,
        key.level,
        key.target,
        undefined,
        undefined,
        PER_ACTION.has(key.level) ? action : undefined,
      );

      if (!(n < OWN_MAX)) {
        throw new NxdError(
          'limit',
          `rule limit reached (${OWN_MAX}) for ${t.label}`,
        );
      }

      return (
        insertOwnDomainRow(db, {
          action,
          comment: 'own',
          kind: dom.kind,
          level: key.level,
          name: dom.name,
          target: key.target,
        }) > 0
      );
    },
    { audit: `own-domain ${action} ${key.level} ${key.target} ${shown}` },
  );
};

// deleteOwnDomain returns false when the level has no matching rule —
// a missing store reads as "no rule". Both actions of the name+kind
// go in one transaction; the audit writes only when rows actually
// went.
export const deleteOwnDomain = async (
  ctx: ServerContext,
  t: OwnTarget,
  dom: OwnDomain,
): Promise<boolean> => {
  const key = ownStoreKey(t);

  const n = readStore(ctx.dataDb, (db) =>
    countOwnDomainRows(db, key.level, key.target, dom.name, dom.kind),
  );
  if (n === null || n === 0) {
    return false;
  }

  const shown = ownDomainShown(dom.kind, dom.name);
  const removed = await writeStore(
    ctx,
    (db) =>
      deleteOwnDomainRows(db, key.level, key.target, dom.name, dom.kind) > 0,
    { audit: `own-domain del ${key.level} ${key.target} ${shown}` },
  );

  return removed;
};

// core/users/own-domains.ts — the own-domain rules: resolving an
// "<account> <user> <profile|all>" or "@<account>" target, listing a
// level's rules and the write side. An own_domains row is the rule
// itself, keyed by (level, acct, user, profile) with '' for the
// unused components, and the publish path rebuilds users.cdb about a
// second after each write. Typed: resolveOwnTarget takes an
// OwnTargetSpec and throws NxdError, the write functions take the
// parsed domain.
import type { ParsedOwnDomain } from '../pure/validate.ts';
import type { ServerContext } from '../runtime/context.ts';

import { accountRow } from '../accounts/accounts.ts';
import { profileKey, userKey } from '../pure/format.ts';
import {
  formatOwnDomain,
  isValidName,
  parseOwnDomain,
} from '../pure/validate.ts';
import { NxdError } from '../runtime/errors.ts';
import { readStore } from '../store/db.ts';
import {
  countOwnDomainRows,
  deleteOwnDomainRows,
  insertOwnDomainRow,
  listOwnDomainRows,
  type OwnDomainKey,
} from '../store/entities.ts';
import { writeStore } from '../store/publish.ts';
import { requireStoreUser, storeProfileRow } from './users.ts';

export type OwnLevel = 'account' | 'profile' | 'user';

export interface OwnTarget {
  acct: string;
  label: string; // "@acct" | "acct/user/profile" | "acct/user (all profiles)"
  level: OwnLevel;
  profile: string; // '' unless level === 'profile'
  user: string; // '' unless level is 'user' or 'profile'
}

// The argument pair the domain commands resolve: an account id, or an
// account + user + profile/'all' triple. Commands build it from argv;
// resolveOwnTarget checks the names and the existence.
export type OwnTargetSpec =
  { acct: string } | { account: string; profile: string; user: string };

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
    profile: '',
    user: '',
  };

  if ('acct' in spec) {
    const acct = spec.acct;
    if (!isValidName(acct)) {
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

  const acct = spec.account;
  const { acct: acctName, user } = requireStoreUser(ctx, acct, spec.user);
  const prof = spec.profile;

  if (prof === 'all') {
    target.level = 'user';
    target.label = `${userKey(acctName, user)} (all profiles)`;
  } else {
    if (!isValidName(prof)) {
      throw new NxdError('invalid', `invalid name: ${prof}`);
    }

    if (storeProfileRow(ctx, acctName, user, prof) === null) {
      throw new NxdError(
        'not-found',
        `profile not found: ${profileKey(acctName, user, prof)}`,
      );
    }

    target.level = 'profile';
    target.profile = prof;
    target.label = profileKey(acctName, user, prof);
  }

  target.acct = acctName;
  target.user = user;
  return target;
};

// requireOwnDomain parses the domain argument every write command
// takes and throws 'invalid' when it does not parse.
export const requireOwnDomain = (raw: string): ParsedOwnDomain => {
  const d = parseOwnDomain(raw);
  if (d === null) {
    throw new NxdError('invalid', `invalid domain: ${raw}`);
  }
  return d;
};

// ownStoreKey — the own_domains (level, acct, user, profile) tuple an
// OwnTarget maps to; unused components are ''.
export const ownStoreKey = (t: OwnTarget): OwnDomainKey => {
  switch (t.level) {
    case 'account':
      return { acct: t.acct, level: 'account', profile: '', user: '' };
    case 'profile':
      return {
        acct: t.acct,
        level: 'profile',
        profile: t.profile,
        user: t.user,
      };
    case 'user':
      return { acct: t.acct, level: 'user', profile: '', user: t.user };
  }
};

// listOwnDomains returns the level's allow/deny rows as
// "action domain" lines — a regex-kind row prints its stored bare
// name as "*.name". Sort order: allow before deny, regex before exact
// (the '(\.|^)name$' pattern text sorts before every bare name), then
// name. A missing store reads as an empty list.
export const listOwnDomains = (
  ctx: ServerContext,
  key: OwnDomainKey,
): string[] => {
  const rows = (
    readStore(ctx.dataDb, (db) => listOwnDomainRows(db)) ?? []
  ).filter(
    (r) =>
      r.level === key.level &&
      r.acct === key.acct &&
      r.user === key.user &&
      r.profile === key.profile,
  );

  rows.sort(
    (a, b) =>
      a.action.localeCompare(b.action) ||
      (a.kind === 'regex' ? 0 : 1) - (b.kind === 'regex' ? 0 : 1) ||
      a.name.localeCompare(b.name),
  );

  return rows.map((r) => `${r.action} ${formatOwnDomain(r.kind, r.name)}`);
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
  dom: ParsedOwnDomain,
): Promise<boolean> => {
  const key = ownStoreKey(t);
  const shown = formatOwnDomain(dom.kind, dom.name);

  return writeStore(
    ctx,
    (db) => {
      const n = countOwnDomainRows(
        db,
        key,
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
          acct: key.acct,
          action,
          comment: 'own',
          kind: dom.kind,
          level: key.level,
          name: dom.name,
          profile: key.profile,
          user: key.user,
        }) > 0
      );
    },
    {
      audit: `own-domain ${action} ${key.level} ${key.acct} ${key.user} ${key.profile} ${shown}`,
    },
  );
};

// deleteOwnDomain returns false when the level has no matching rule —
// a missing store reads as "no rule". Both actions of the name+kind
// go in one transaction; the audit writes only when rows actually
// went.
export const deleteOwnDomain = async (
  ctx: ServerContext,
  t: OwnTarget,
  dom: ParsedOwnDomain,
): Promise<boolean> => {
  const key = ownStoreKey(t);

  const n = readStore(ctx.dataDb, (db) =>
    countOwnDomainRows(db, key, dom.name, dom.kind),
  );
  if (n === null || n === 0) {
    return false;
  }

  const shown = formatOwnDomain(dom.kind, dom.name);
  const removed = await writeStore(
    ctx,
    (db) => deleteOwnDomainRows(db, key, dom.name, dom.kind) > 0,
    {
      audit: `own-domain del ${key.level} ${key.acct} ${key.user} ${key.profile} ${shown}`,
    },
  );

  return removed;
};

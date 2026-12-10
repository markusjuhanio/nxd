// core/users/own-domains.ts — the own-domain rules: resolving an
// "<account> <user> <profile|all>" or "@<account>" target, listing
// a level's rules, and the write side. an own_domains row is keyed
// by (level, acct, user, profile) with '' for unused components;
// the publish path rebuilds users.cdb about a second after each
// write. Typed: resolveOwnTarget takes an OwnTargetSpec and throws
// NxdError; the write functions take the parsed domain.
import type { ParsedOwnDomain } from '../pure/validate.ts';
import type { ServerContext } from '../runtime/context.ts';

import { readAccountRow } from '../accounts/accounts.ts';
import { profileKey, userKey } from '../pure/format.ts';
import {
  formatOwnDomain,
  isValidName,
  parseOwnDomain,
} from '../pure/validate.ts';
import { NxdError } from '../runtime/errors.ts';
import { readStore } from '../store/db.ts';
import { writeStore } from '../store/publish.ts';
import {
  countOwnDomainRows,
  deleteOwnDomainRows,
  insertOwnDomainRow,
  listOwnDomainRows,
  type OwnDomainKey,
  type OwnDomainRow,
} from '../store/tables/own-domains.ts';
import { readProfileRow, requireUser } from './users.ts';

export type OwnLevel = 'account' | 'profile' | 'user';

export interface OwnTarget {
  acct: string;
  label: string; // "@acct" | "acct/user/profile" | "acct/user (all profiles)"
  level: OwnLevel;
  profile: string; // '' unless level === 'profile'
  user: string; // '' unless level is 'user' or 'profile'
}

// the argument pair the domain commands resolve: an account id, or an
// account + user + profile/'all' triple. parseOwnTargetArgs builds it
// from argv; resolveOwnTarget checks the names and the existence.
export type OwnTargetSpec =
  { acct: string } | { account: string; profile: string; user: string };

// parseOwnTargetArgs reads the leading target arguments every
// own-domain command takes: '@<account>' consumes one argument, the
// '<account> <user> <profile|all>' shape consumes three. it throws
// 'usage' when the target arguments are missing; the command passes
// its usage text and checks the arguments that follow the target.
export const parseOwnTargetArgs = (
  args: string[],
  usage: string,
): { remainingArgs: string[]; targetSpec: OwnTargetSpec } => {
  if (args.length > 0 && args[0].startsWith('@')) {
    return {
      remainingArgs: args.slice(1),
      targetSpec: { acct: args[0].slice(1) },
    };
  }
  if (args.length < 3) {
    throw new NxdError('usage', usage);
  }
  return {
    remainingArgs: args.slice(3),
    targetSpec: { account: args[0], profile: args[2], user: args[1] },
  };
};

// resolveOwnTarget throws NxdError — 'invalid' for a bad or ambiguous
// name, 'not-found' for an unknown account, user or profile. the
// argument-count usage checks stay in the commands.
export const resolveOwnTarget = (
  ctx: ServerContext,
  spec: OwnTargetSpec,
): OwnTarget => {
  if ('acct' in spec) {
    const account = spec.acct;
    if (!isValidName(account)) {
      throw new NxdError('invalid', `invalid name: ${account}`);
    }

    if (readAccountRow(ctx, account) === null) {
      throw new NxdError('not-found', `unknown account: ${account}`);
    }

    return {
      acct: account,
      label: `@${account}`,
      level: 'account',
      profile: '',
      user: '',
    };
  }

  const account = spec.account;
  const { user } = requireUser(ctx, account, spec.user);
  const profile = spec.profile;

  if (profile === 'all') {
    return {
      acct: account,
      label: `${userKey(account, user)} (all profiles)`,
      level: 'user',
      profile: '',
      user,
    };
  }

  if (!isValidName(profile)) {
    throw new NxdError('invalid', `invalid name: ${profile}`);
  }

  if (readProfileRow(ctx, account, user, profile) === null) {
    throw new NxdError(
      'not-found',
      `profile not found: ${profileKey(account, user, profile)}`,
    );
  }

  return {
    acct: account,
    label: profileKey(account, user, profile),
    level: 'profile',
    profile,
    user,
  };
};

// requireOwnDomain parses the domain argument every write command
// takes and throws 'invalid' when it does not parse.
export const requireOwnDomain = (raw: string): ParsedOwnDomain => {
  const domain = parseOwnDomain(raw);
  if (domain === null) {
    throw new NxdError('invalid', `invalid domain: ${raw}`);
  }
  return domain;
};

// ownDomainKey — the own_domains (level, acct, user, profile) tuple an
// OwnTarget maps to; unused components are ''.
export const ownDomainKey = (target: OwnTarget): OwnDomainKey => {
  switch (target.level) {
    case 'account':
      return {
        acct: target.acct,
        level: 'account',
        profile: '',
        user: '',
      };
    case 'profile':
      return {
        acct: target.acct,
        level: 'profile',
        profile: target.profile,
        user: target.user,
      };
    case 'user':
      return {
        acct: target.acct,
        level: 'user',
        profile: '',
        user: target.user,
      };
  }
};

const ownDomainKindOrder = (kind: OwnDomainRow['kind']): number => {
  return kind === 'regex' ? 0 : 1;
};

// listOwnDomains returns the level's allow/deny rows as
// "action domain" lines — a regex-kind row prints its stored bare
// name as "*.name". sort order: allow before deny, regex before exact
// (the '(\.|^)name$' pattern text sorts before every bare name), then
// name. a missing store reads as an empty list.
export const listOwnDomains = (
  ctx: ServerContext,
  key: OwnDomainKey,
): string[] => {
  const rows = (
    readStore(ctx.dataDb, (database) => listOwnDomainRows(database)) ?? []
  ).filter(
    (rule) =>
      rule.level === key.level &&
      rule.acct === key.acct &&
      rule.user === key.user &&
      rule.profile === key.profile,
  );

  rows.sort(
    (first, second) =>
      first.action.localeCompare(second.action) ||
      ownDomainKindOrder(first.kind) - ownDomainKindOrder(second.kind) ||
      first.name.localeCompare(second.name),
  );

  return rows.map(
    (rule) => `${rule.action} ${formatOwnDomain(rule.kind, rule.name)}`,
  );
};

// ---------- write side ----------

export type OwnAction = 'allow' | 'deny';

// how the cap counts: profile rules count both actions together, user
// and account rules count per action.
const MAX_OWN_RULES = 200;
const PER_ACTION_LEVELS: ReadonlySet<OwnLevel> = new Set(['account', 'user']);

// addOwnDomain runs the cap check and the insert in the same
// writeStore transaction — hitting the limit rolls back before audit
// or publish. the comment 'own' marks CLI-made rules; imported admin
// rules keep their own reason text.
export const addOwnDomain = async (
  ctx: ServerContext,
  target: OwnTarget,
  action: OwnAction,
  domain: ParsedOwnDomain,
): Promise<boolean> => {
  const key = ownDomainKey(target);
  const shown = formatOwnDomain(domain.kind, domain.name);

  return writeStore(
    ctx,
    (database) => {
      const ruleCount = countOwnDomainRows(
        database,
        key,
        undefined,
        undefined,
        PER_ACTION_LEVELS.has(key.level) ? action : undefined,
      );

      if (ruleCount >= MAX_OWN_RULES) {
        throw new NxdError(
          'limit',
          `rule limit reached (${MAX_OWN_RULES}) for ${target.label}`,
        );
      }

      return (
        insertOwnDomainRow(database, {
          acct: key.acct,
          action,
          comment: 'own',
          kind: domain.kind,
          level: key.level,
          name: domain.name,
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
// a missing store reads as "no rule". both actions of the name+kind
// go in one transaction; the audit writes only when rows actually
// went.
export const deleteOwnDomain = async (
  ctx: ServerContext,
  target: OwnTarget,
  domain: ParsedOwnDomain,
): Promise<boolean> => {
  const key = ownDomainKey(target);

  const ruleCount = readStore(ctx.dataDb, (database) =>
    countOwnDomainRows(database, key, domain.name, domain.kind),
  );
  if (ruleCount === null || ruleCount === 0) {
    return false;
  }

  const shown = formatOwnDomain(domain.kind, domain.name);
  const removed = await writeStore(
    ctx,
    (database) =>
      deleteOwnDomainRows(database, key, domain.name, domain.kind) > 0,
    {
      audit: `own-domain del ${key.level} ${key.acct} ${key.user} ${key.profile} ${shown}`,
    },
  );

  return removed;
};

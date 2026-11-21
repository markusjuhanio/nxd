// core/users/own-domains.ts — the own-domain rules: resolving a
// <user> <profile> | <user> all | @<account> | service target,
// listing a level's rules and the write side. Store-only since C2-1
// (was core/pihole/own-domains.ts): the Pi-hole group machinery,
// gravity.db SQL and `pihole reloadlists` are gone — an own_domains
// row IS the rule and the publish path rebuilds users.cdb ~1 s after
// each write. Typed like the port was: resolveOwnTarget takes an
// OwnTargetSpec and throws NxdError, the write functions take the
// parsed domain.
import type { OwnDomain } from '../pure/validate.ts';
import type { ServerContext } from '../runtime/context.ts';
import type { OwnDomainKind, OwnDomainLevel } from '../store/db.ts';

import { accountRow } from '../accounts/accounts.ts';
import { ownDomainShown, parseOwnDomain, validName } from '../pure/validate.ts';
import { NxdError } from '../runtime/errors.ts';
import {
  countOwnDomainRows,
  deleteOwnDomainRows,
  insertOwnDomainRow,
  listOwnDomainRows,
  readStore,
} from '../store/db.ts';
import { writeStore } from '../store/publish.ts';
import { requireStoreUser, storeProfileRow } from './users.ts';

export type OwnLevel = 'account' | 'profile' | 'service' | 'user';

export interface OwnTarget {
  acct: string;
  label: string; // "@acct" | "user/profile" | "user (all profiles)" | "service"
  level: OwnLevel;
  prof: string;
  usr: string;
}

// The argument pair the domain commands resolve: an account id, a user
// id + profile/'all', or the literal service level (target '', the
// rules every profile shares). Commands build it from argv;
// resolveOwnTarget checks the names and existence.
export type OwnTargetSpec =
  { acct: string } | { profile: string; user: string } | { service: true };

// The old own_args checks as NxdError — 'invalid' for bad/ambiguous
// names, 'not-found' for an unknown account, user or profile. The
// argument-count usage checks stay in the commands (they own 'usage').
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
  if ('service' in spec) {
    target.level = 'service';
    target.label = 'service';
    return target;
  }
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
  // the resolve_user + row existence pair (store readers since b3-1)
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

// The domain argument every write command takes, 'invalid' when it
// does not parse.
export const requireOwnDomain = (raw: string): OwnDomain => {
  const d = parseOwnDomain(raw);
  if (d === null) {
    throw new NxdError('invalid', `invalid domain: ${raw}`);
  }
  return d;
};

// ownStoreKey — the own_domains (level, target) an OwnTarget maps to.
// The service level's target is '' (the rules apply globally).
export const ownStoreKey = (
  t: OwnTarget,
): { level: OwnLevel; target: string } => {
  switch (t.level) {
    case 'account':
      return { level: 'account', target: t.acct };
    case 'profile':
      return { level: 'profile', target: `${t.usr}/${t.prof}` };
    case 'service':
      return { level: 'service', target: '' };
    case 'user':
      return { level: 'user', target: t.usr };
  }
};

// The level's allow/deny rows as "action domain" lines — regex-kind
// rows print the stored bare name as "*.name" like own_show_name did.
// The old gravity ORDER BY (type % 2, domain) maps to: allow before
// deny, regex before exact (the '(\.|^)name$' pattern text sorted
// before every bare name), then name. A missing store reads as an
// empty list — the commands print `· 0` / `  none` either way.
export const listOwnDomains = (ctx: ServerContext, t: OwnTarget): string[] => {
  const key = ownStoreKey(t);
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

// The old OWN_MAX (own-domains.inc:17). The cap keeps the group
// semantics it had in gravity: profile and service rules count both
// actions together (the p_ group was shared), user and account count
// per action (ua_/ud_, aa_/ad_ were separate groups).
const OWN_MAX = 200;
const PER_ACTION: ReadonlySet<OwnLevel> = new Set(['account', 'user']);

// own_add store-only: the cap check and the insert run in the same
// writeStore transaction — a limit hit rolls back before audit or
// publish, a store failure exits non-zero like before. comment 'own'
// marks CLI-made rules (imported admin rules keep their reason).
export const addOwnDomain = async (
  ctx: ServerContext,
  t: OwnTarget,
  action: OwnAction,
  dom: OwnDomain,
): Promise<void> => {
  const key = ownStoreKey(t);
  const shown = ownDomainShown(dom.kind, dom.name);
  await writeStore(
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
      // the `n -lt 200` test — a limit breach reads as 'limit'
      if (!(n < OWN_MAX)) {
        throw new NxdError(
          'limit',
          `rule limit reached (${OWN_MAX}) for ${t.label}`,
        );
      }
      insertOwnDomainRow(db, {
        action,
        comment: 'own',
        kind: dom.kind,
        level: key.level,
        name: dom.name,
        target: key.target,
      });
    },
    {
      audit: `own-domain ${action} ${key.level} ${key.target} ${shown}`,
      files: [],
    },
  );
};

// own_del store-only: false when the level has no matching rule — a
// missing store reads as "no rule" exactly like the failed gravity
// read did. Both actions of the name+kind go in one transaction; the
// audit writes only when rows actually went (like dropOwnStoreRows).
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
  const { value: removed } = await writeStore(
    ctx,
    (db) =>
      deleteOwnDomainRows(db, key.level, key.target, dom.name, dom.kind) > 0,
    { audit: `own-domain del ${key.level} ${key.target} ${shown}`, files: [] },
  );
  return removed;
};

// Count-gated own_domains delete + audit: no matching rows (or no
// store at all) writes nothing and audits nothing. name/kind narrow to
// one rule's both actions; omitted → the whole level+target.
const dropOwnStoreRows = async (
  ctx: ServerContext,
  level: OwnDomainLevel,
  target: string,
  name?: string,
  kind?: OwnDomainKind,
  audit = `own-domain drop ${level} ${target}`,
): Promise<void> => {
  const n = readStore(ctx.dataDb, (db) =>
    countOwnDomainRows(db, level, target, name, kind),
  );
  if (n === null || n === 0) {
    return;
  }
  await writeStore(
    ctx,
    (db) => {
      deleteOwnDomainRows(db, level, target, name, kind);
    },
    { audit, files: [] },
  );
};

// ownStoreDrop — the level's own_domains rows on account/user/profile
// deletion. Unconditional since C2-1: the store rows are the rules, no
// Pi-hole group existence gates the drop any more.
export const ownStoreDrop = async (
  ctx: ServerContext,
  t: OwnTarget,
): Promise<void> => {
  const key = ownStoreKey(t);
  await dropOwnStoreRows(ctx, key.level, key.target);
};

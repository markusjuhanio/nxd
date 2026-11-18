// core/accounts/lifecycle.ts — the account write side of the
// core/commands split (decision 2026-11-17, step 4): add account (row +
// shared 150 qps limit), set user/profile quotas, delete account (row +
// limit + own groups). Typed: data out, NxdError / ExecError on failure,
// no io, no prompts, no exit codes.
import { randomBytes } from 'node:crypto';
import { chmodSync, writeFileSync } from 'node:fs';

import type { ServerContext } from '../runtime/context.ts';

import { applyLimit } from '../dnsdist/limits.ts';
import { ownDrop, ownHasGroups } from '../pihole/own-domains.ts';
import { reloadLists } from '../pihole/reload.ts';
import {
  bashTestInt,
  validAccountId,
  validName,
  validQps,
} from '../pure/validate.ts';
import { NxdError } from '../runtime/errors.ts';
import { atomicRewrite, isFile, readIfExists } from '../runtime/fsx.ts';
import { accountRowStats, accountUsers } from '../users/users.ts';
import { appendAccountRow, setQuotaLimits } from './accounts.ts';

// add-account.sh:10 — ERE ^[^[:space:]"\\]+@[^[^:space:]"\\]+$; POSIX
// [[:space:]] ≈ JS \s for the admin-typed inputs this sees.
const CONTACT_RE = /^[^\s"\\]+@[^\s"\\]+$/;

export interface AddAccountResult {
  id: string;
}

// add-account.sh — the row append plus the shared 150 qps limit; the
// command owns the usage check and prints 'account created:' through
// opts.onCreated so the line lands on stdout before an applyLimit
// failure exactly like today's write before the rate-limit call.
export const addAccount = async (
  ctx: ServerContext,
  contact: string,
  opts?: { id?: string; onCreated?: (id: string) => void },
): Promise<AddAccountResult> => {
  // add-account.sh:11 — contact must be an email address
  if (!CONTACT_RE.test(contact)) {
    throw new NxdError('invalid', 'contact must be an email address');
  }
  // add-account.sh:12-15 — create accounts.lua when absent (root:root
  // 640 like printf > + chmod 640)
  if (!isFile(ctx.accountsLua)) {
    writeFileSync(ctx.accountsLua, 'return {\n}\n');
    chmodSync(ctx.accountsLua, 0o640);
  }
  let text = readIfExists(ctx.accountsLua) ?? '';
  // add-account.sh:16-21 — generate a+6hex until the id is unused
  // (od -An -N3 -tx1 /dev/urandom | tr -d → 3 bytes = 6 hex chars)
  let id = opts?.id ?? '';
  if (id === '') {
    do {
      id = `a${randomBytes(3).toString('hex')}`;
    } while (text.includes(`id="${id}"`));
  }
  // add-account.sh:22-28 — validate, then duplicate id/contact checks
  if (!validAccountId(id)) {
    throw new NxdError('invalid', 'invalid id: use a-z and 0-9, 2-16 chars');
  }
  if (text.includes(`id="${id}"`)) {
    throw new NxdError('conflict', `account already exists: ${id}`);
  }
  if (text.includes(`contact="${contact}"`)) {
    throw new NxdError('conflict', 'contact already has an account');
  }
  // add-account.sh:29-30 — sed -i '$d' + printf row (sed -i parity:
  // atomicRewrite keeps the existing owner/mode)
  text = appendAccountRow(text, id, contact);
  atomicRewrite(ctx.accountsLua, text);
  // add-account.sh:31 — 'account created: ID' via the hook BEFORE the
  // limit write: an applyLimit failure must leave it on stdout
  opts?.onCreated?.(id);
  // add-account.sh:32 — /usr/local/sbin/rate-limit.sh "@$ID" 150
  // >/dev/null under set -e: applyLimit throws; runMain maps it to the
  // same stderr + non-zero exit.
  await applyLimit(ctx, `@${id}`, '150');
  return { id };
};

// set-quota.sh — user/profile limits of an account; refuses limits below
// current usage. Strings kept verbatim so '08' is written and echoed.
// The command owns the usage check and prints the 'quota for' line.
export const setAccountQuota = (
  ctx: ServerContext,
  acct: string,
  maxUsers: string,
  maxProfiles: string,
): void => {
  // set-quota.sh:12-14 — name, then both numbers, then >= 1 (bash [ ]
  // decimal compares via bashTestInt; null = >int64 → same || branch)
  if (!validName(acct)) {
    throw new NxdError('invalid', 'account must be a-z0-9');
  }
  if (!validQps(maxUsers) || !validQps(maxProfiles)) {
    throw new NxdError('invalid', 'limits must be numbers');
  }
  const muN = bashTestInt(maxUsers);
  const mpN = bashTestInt(maxProfiles);
  if (muN === null || muN < 1n || mpN === null || mpN < 1n) {
    throw new NxdError('invalid', 'limits must be at least 1');
  }
  const accountsText = readIfExists(ctx.accountsLua) ?? '';
  // set-quota.sh:15 — grep -q on a missing file exits 2 → unknown account
  if (!accountsText.includes(`id="${acct}"`)) {
    throw new NxdError('not-found', `unknown account: ${acct}`);
  }
  // set-quota.sh:16-17 — NU unique users / NP matching lines; on a
  // missing users.lua grep -c fails → NP='' → the -ge test errors → the
  // || branch fires with an empty count (bug-compatible).
  const usersText = readIfExists(ctx.usersLua);
  const stats = usersText === null ? null : accountRowStats(usersText, acct);
  const nu = stats?.users ?? 0;
  if (muN < BigInt(nu)) {
    throw new NxdError('limit', `account uses ${nu} users, limit too low`);
  }
  if (stats === null) {
    throw new NxdError('limit', 'account uses  profiles, limit too low');
  }
  const np = stats.profiles;
  if (mpN < BigInt(np)) {
    throw new NxdError('limit', `account uses ${np} profiles, limit too low`);
  }
  // set-quota.sh:20-21 — sed -i preserving owner/mode (sed -i parity);
  // the command prints the echo
  atomicRewrite(
    ctx.accountsLua,
    setQuotaLimits(accountsText, acct, maxUsers, maxProfiles),
  );
};

// del-account.sh — everything after the confirm (the command owns it,
// checks included: it runs the same name/existence/has-users checks
// before the prompt like today). Deletes the row, clears the shared
// rate limit and drops the account-level own-domain groups (aa_/ad_).
// The old tolerated ownDrop/reloadLists failure now propagates as
// ExecError — runMain maps it to the same child exit code; one stderr
// line is added on that path (plan Limits).
export const deleteAccount = async (
  ctx: ServerContext,
  acct: string,
): Promise<void> => {
  // del-account.sh:6-7 — valid_name ^[a-z0-9]+$
  if (!validName(acct)) {
    throw new NxdError('invalid', `invalid name: ${acct}`);
  }
  const accountsText = readIfExists(ctx.accountsLua) ?? '';
  // del-account.sh:10 — grep -q 'id="ACCT"' (2>/dev/null)
  if (!accountsText.includes(`id="${acct}"`)) {
    throw new NxdError('not-found', `unknown account: ${acct}`);
  }
  // del-account.sh:11-16 — users of the account: the command runs the
  // same check before the confirm; this re-check guards API callers
  const users = accountUsers(readIfExists(ctx.usersLua) ?? '', acct);
  if (users.length > 0) {
    throw new NxdError(
      'conflict',
      `account ${acct} still has users: ${users.map((u) => `${u} `).join('')}\n` +
        'delete them first with del-user.',
    );
  }
  // del-account.sh:19 — sed -i '/id="ACCT"/d' re-reads the file at write
  // time: a fresh read keeps edits made during the confirm. A vanished
  // file now reports 'unknown account' instead of today's silent exit 1.
  const fresh = readIfExists(ctx.accountsLua);
  if (fresh === null) {
    throw new NxdError('not-found', `unknown account: ${acct}`);
  }
  atomicRewrite(
    ctx.accountsLua,
    fresh
      .split('\n')
      .filter((l) => !l.includes(`id="${acct}"`))
      .join('\n'),
  );
  // del-account.sh:20 — /usr/local/sbin/rate-limit.sh "@$ACCT" 0
  // >/dev/null under set -e: applyLimit throws.
  await applyLimit(ctx, `@${acct}`, '0');
  // del-account.sh:22-24 — drop the account-level own groups and reload
  // only when they exist; the try/catch → execCode is gone: ExecError
  // propagates and runMain maps it to the same child exit code
  const t = {
    acct,
    label: `@${acct}`,
    level: 'account' as const,
    prof: '',
    usr: '',
  };
  if (await ownHasGroups(ctx, t)) {
    await ownDrop(ctx, t);
    await reloadLists(ctx);
  }
};

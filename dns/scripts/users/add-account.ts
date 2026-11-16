#!/usr/bin/env node
// add-account.ts — create an account row in accounts.lua (ports
// add-account.sh; set -e). Default limits: 5 users, 20 profiles, and a
// 150 qps shared rate limit applied through the limits.lua path.
import { randomBytes } from 'node:crypto';
import { chmodSync, writeFileSync } from 'node:fs';

import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import { appendAccountRow } from '../../../core/accounts/accounts.ts';
import { applyLimit } from '../../../core/dnsdist/limits.ts';
import { validAccountId } from '../../../core/pure/validate.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import {
  atomicRewrite,
  isFile,
  readIfExists,
} from '../../../core/runtime/fsx.ts';

const USAGE = 'usage: add-account.sh <contact-email> [id]';
// add-account.sh:10 — ERE ^[^[:space:]"\\]+@[^[^:space:]"\\]+$; POSIX
// [[:space:]] ≈ JS \s for the admin-typed inputs this sees.
const CONTACT_RE = /^[^\s"\\]+@[^\s"\\]+$/;

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // add-account.sh:7-8 — ${1:?usage}; ${2:-} unset or empty → ''
  const contact = args[0] ?? '';
  let id = args[1] ?? '';
  if (contact === '') {
    io.err.write(`${USAGE}\n`);
    return 1;
  }
  // add-account.sh:11 — contact must be an email address
  if (!CONTACT_RE.test(contact)) {
    io.err.write('contact must be an email address\n');
    return 1;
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
  if (id === '') {
    do {
      id = `a${randomBytes(3).toString('hex')}`;
    } while (text.includes(`id="${id}"`));
  }
  // add-account.sh:22-28 — validate, then duplicate id/contact checks
  if (!validAccountId(id)) {
    io.err.write('invalid id: use a-z and 0-9, 2-16 chars\n');
    return 1;
  }
  if (text.includes(`id="${id}"`)) {
    io.err.write(`account already exists: ${id}\n`);
    return 1;
  }
  if (text.includes(`contact="${contact}"`)) {
    io.err.write('contact already has an account\n');
    return 1;
  }
  // add-account.sh:29-30 — sed -i '$d' + printf row (sed -i parity:
  // atomicRewrite keeps the existing owner/mode)
  text = appendAccountRow(text, id, contact);
  atomicRewrite(ctx.accountsLua, text);
  // add-account.sh:31 — account created: ID
  io.out.write(`account created: ${id}\n`);
  // add-account.sh:32 — /usr/local/sbin/rate-limit.sh "@$ID" 150 >/dev/null
  // under set -e: stdout discarded, stderr + exit code kept. applyLimit
  // returns the failure message; print it and exit 1 like bash.
  const r = await applyLimit(ctx, `@${id}`, '150');
  if (!r.ok) {
    io.err.write(`${r.message}\n`);
    return 1;
  }
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}

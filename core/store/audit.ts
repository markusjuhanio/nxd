// The data-write audit log: every store write appends one line to
// /var/lib/admin-audit/data.log — '<isoLocal> <actor> <what>' — so who
// changed the business data is answerable even though the generated
// files carry no history. The actor is the sudo caller when the command
// ran under sudo, else the process user. No reader yet.
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { isoLocal } from '../pure/format.ts';

// the log is one event per line — a CR/LF smuggled inside a field
// would forge extra lines.
const stripNl = (s: string): string => {
  return s.replace(/[\r\n]/g, '');
};

export const appendDataAudit = (ctx: ServerContext, what: string): void => {
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  const actor = stripNl(process.env.SUDO_USER || process.env.USER || 'unknown');
  const stamp = isoLocal(ctx.deps.nowMs ?? Date.now());
  appendFileSync(
    join(ctx.adminAuditDir, 'data.log'),
    `${stamp} ${actor} ${stripNl(what)}\n`,
  );
};

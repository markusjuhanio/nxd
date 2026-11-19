// core/store/audit.ts — the data-write audit log (roadmap 2b2, owner
// decision report Q4): every store write appends one line to
// /var/lib/admin-audit/data.log — '<isoLocal> <actor> <what>' — so who
// changed the business data is answerable even though the generated
// .lua files carry no history. The actor is the sudo caller when the
// command ran under sudo, else the process user. No reader yet.
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { isoLocal } from '../pure/format.ts';

export const appendDataAudit = (ctx: ServerContext, what: string): void => {
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  const actor = process.env.SUDO_USER || process.env.USER || 'unknown';
  const stamp = isoLocal(ctx.nowMs ?? Date.now());
  appendFileSync(
    join(ctx.adminAuditDir, 'data.log'),
    `${stamp} ${actor} ${what}\n`,
  );
};

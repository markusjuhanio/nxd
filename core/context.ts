// core/context.ts — every server path in one object. Commands take a
// ServerContext so tests run against a temp-dir copy; entry points never
// construct one, they get serverContext from runEntry (core/cli.ts).
import type { Runner } from './exec.ts';

export interface ServerContext {
  accountsLua: string;
  checkReset: string;
  configEnv: string;
  debugDir: string;
  debugLua: string;
  gravityDb: string;
  limitsLua: string;
  nowMs?: number; // test hook: fixes "now" for date-dependent commands
  ratelimitStats: string;
  runner?: Runner; // test hook: fake child_process for exec.run/pipe/stream
  statsDir: string;
  usersLua: string;
}

export const serverContext: ServerContext = {
  accountsLua: '/opt/nxd/dns/data/accounts.lua',
  checkReset: '/etc/check-reset',
  configEnv: '/opt/nxd/dns/config.env',
  debugDir: '/run/nxd-debug',
  debugLua: '/opt/nxd/dns/data/debug.lua',
  gravityDb: '/etc/pihole/gravity.db',
  limitsLua: '/opt/nxd/dns/data/limits.lua',
  ratelimitStats: '/run/dnsdist/ratelimit.stats',
  statsDir: '/var/lib/nxd-stats',
  usersLua: '/opt/nxd/dns/data/users.lua',
};
